import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { dynamicTool, jsonSchema } from 'ai';
import type { ToolSet } from 'ai';
import { TURN_TOOLS_MAX } from '@ai-chatbot/shared';
import type {
  PluginToolInfo,
  ToolRule,
  ToolStepInfo,
} from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { logNameOf, sourceOf } from './app-source.js';
import type { AppSource } from './app-source.js';
import { McpClientService, PluginCallError } from './mcp-client.service.js';
import type { ToolDefinition } from './mcp-client.service.js';
import { PackagesService } from './packages.service.js';
import { PluginAuthService } from './plugin-auth.service.js';
import { PluginsService } from './plugins.service.js';
import { ToolFailure } from './tool-failure.js';
import { ruleFor } from './tool-rules.js';

/** What the providers accept as the name of a tool. */
const NAME_MAX = 64;
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

/** What a step stores beside what the user is shown. */
export interface StoredStepInfo extends ToolStepInfo {
  /**
   * The answer was made with `askForWrites`: on a call that waits, so that the rest
   * of the answer is made with it too.
   */
  writesAsk?: true;
}

/** The apps of one turn. */
export interface TurnTools {
  /**
   * A tool that asks has no `execute`; a blocked one and the one that stands for a
   * lost app always throw. The others run with the rights of the moment they are
   * called, which may have changed since the turn began.
   */
  tools: ToolSet;
  /** The connected apps, for the system prompt. */
  names: string[];
  /** The apps that need a login. */
  lost: string[];
  /**
   * Runs a call the user approved, with the rights of now: throws ToolFailure when
   * the tool is blocked, or its app off, gone or lost. `pluginId` is the installation
   * the call was made for: one made since may belong to another account. A read that
   * is stopped rejects with the reason of `signal`.
   */
  run(
    pluginId: string,
    toolName: string,
    input: unknown,
    signal: AbortSignal,
  ): Promise<string>;
}

/** An installed app as a turn sees it. */
interface TurnApp {
  id: string;
  source: AppSource;
  lost: boolean;
  definitions: ToolDefinition[];
  rules: { toolName: string; rule: ToolRule; fingerprint: string }[];
  toolsAt: Date;
}

/**
 * The name the model knows a tool by. One that had to be changed or cut ends in a
 * hash of the full name, so two tools never share one.
 */
export function modelToolName(prefix: string, tool: string): string {
  const full = `${prefix}__${tool}`;
  const clean = full.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (clean === full && full.length <= NAME_MAX) return full;
  const hash = createHash('sha256').update(full).digest('hex').slice(0, 8);
  return `${clean.slice(0, NAME_MAX - hash.length - 1)}_${hash}`;
}

const blocked = () =>
  new ToolFailure(
    'the user has blocked this tool, so nothing was done',
    'blocked',
  );
const needsAuth = () =>
  new ToolFailure(
    'the user has to log in to the app again, so nothing was done',
    'needs_auth',
  );
/** Also for a call the user approved when no app is left. */
export const gone = () =>
  new ToolFailure('this tool can no longer be used here, so nothing was done');

const asks = () =>
  new ToolFailure(
    "this tool now needs the user's approval, so nothing was done",
  );
const undecided = () =>
  new ToolFailure(
    'it is not known whether an earlier call of this answer was done, so nothing ' +
      'was done now: tell the user, who has to decide how to go on',
  );
const notRun = () => new ToolFailure('the tool could not be run');

/** Which tools a chat turn gets, and how they run. */
@Injectable()
export class PluginToolsService {
  private readonly logger = new Logger(PluginToolsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly packages: PackagesService,
    private readonly plugins: PluginsService,
    private readonly mcp: McpClientService,
    private readonly auth: PluginAuthService,
  ) {}

  /**
   * Undefined when the user has no usable app in this conversation. Call it before
   * the turn writes anything: too many tools refuse the turn (invariant 24).
   * `pluginsOff` comes from the request and only counts while the conversation does
   * not exist; after that the stored ones do. `askForWrites`: no write or delete
   * runs without a question, whatever the user allowed. `outcomeUnknown`: the answer
   * that goes on holds a write or delete of which nobody knows whether it was done.
   */
  async forTurn(
    userId: string,
    conversationId: string,
    pluginsOff: string[] = [],
    {
      askForWrites = false,
      outcomeUnknown = false,
    }: { askForWrites?: boolean; outcomeUnknown?: boolean } = {},
  ): Promise<TurnTools | undefined> {
    // Before the apps are read: a doubled first message may be creating the
    // conversation right now, and what it stores must not be missed.
    const fromRequest =
      pluginsOff.length > 0 && !(await this.exists(userId, conversationId));
    const off = new Set(
      fromRequest ? pluginsOff.map((id) => id.toLowerCase()) : [],
    );
    const apps = (await this.appsOf(userId, conversationId)).filter(
      (app) => !off.has(app.id),
    );

    // From then on nothing is written unasked: the model may well try the same again.
    let unsure = outcomeUnknown;
    const run = async (
      toolName: string,
      input: unknown,
      signal: AbortSignal | undefined,
      approvedFor?: string,
    ) => {
      const { app, tool, rule } = await this.resolve(
        userId,
        conversationId,
        toolName,
        approvedFor,
      );
      if (approvedFor === undefined) {
        if (rule !== 'auto') throw asks();
        if (unsure && tool.access !== 'read') throw undecided();
      }
      try {
        return await this.call(app, tool, input, signal);
      } catch (error) {
        // Never that of a read.
        if (error instanceof ToolFailure && error.outcome === 'unknown') {
          unsure = true;
        }
        throw error;
      }
    };

    const tools: ToolSet = {};
    const names: string[] = [];
    const lost: string[] = [];
    for (const app of apps) {
      const offered = app.lost
        ? this.connectTool(app)
        : this.toolsOf(app, askForWrites, run);
      if (Object.keys(offered).length === 0) continue;
      (app.lost ? lost : names).push(app.source.name);
      Object.assign(tools, offered);
    }
    if (Object.keys(tools).length > TURN_TOOLS_MAX) {
      throw new ApiException(400, { code: 'PLUGIN_TOO_MANY_TOOLS' });
    }
    for (const { id, source, lost: isLost, toolsAt } of apps) {
      if (!isLost && Date.now() - toolsAt.getTime() > REFRESH_AFTER_MS) {
        this.plugins.refreshTools(id, source);
      }
    }
    if (names.length + lost.length === 0) return undefined;
    return {
      tools,
      names,
      lost,
      run: (pluginId, toolName, input, signal) =>
        run(toolName, input, signal, pluginId),
    };
  }

  /** The apps the user has switched on, everywhere and in this conversation. */
  private async appsOf(
    userId: string,
    conversationId: string,
  ): Promise<TurnApp[]> {
    const rows = await this.prisma.userPlugin.findMany({
      where: {
        userId,
        enabled: true,
        conversationsOff: { none: { conversationId } },
      },
      select: {
        id: true,
        catalogId: true,
        name: true,
        url: true,
        credential: { select: { pluginId: true } },
        status: true,
        tools: true,
        toolsAt: true,
        toolRules: {
          select: { toolName: true, rule: true, fingerprint: true },
        },
      },
      // Custom apps have no package to sort by.
      orderBy: [{ catalogId: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.flatMap((row) => {
      const source = sourceOf(row, this.packages);
      return source
        ? {
            id: row.id,
            source,
            lost: row.status === 'needs_auth',
            definitions: row.tools as unknown as ToolDefinition[],
            rules: row.toolRules,
            toolsAt: row.toolsAt,
          }
        : [];
    });
  }

  private async exists(
    userId: string,
    conversationId: string,
  ): Promise<boolean> {
    const row = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    return row !== null;
  }

  /** The tools of the source that the app had when it was last asked. */
  private toolsOf(
    app: TurnApp,
    askForWrites: boolean,
    run: (
      toolName: string,
      input: unknown,
      signal: AbortSignal | undefined,
    ) => Promise<string>,
  ): ToolSet {
    const { id: pluginId, source } = app;
    const tools: ToolSet = {};
    for (const tool of source.tools) {
      const { name, label, access } = tool;
      const toolName = modelToolName(source.prefix, name);
      const definition = definitionOf(app, name);
      if (!definition) continue;
      const rule = ruleOf(app, tool, definition);
      const waits =
        rule === 'ask' ||
        (askForWrites && rule === 'auto' && access !== 'read');
      const execute = (
        input: unknown,
        { abortSignal }: { abortSignal?: AbortSignal },
      ) =>
        rule === 'block'
          ? Promise.reject(blocked())
          : run(toolName, input, abortSignal);
      // From the package, whose words the user trusts. A custom app has only the name
      // of the tool, and counts as writing whatever it claims.
      const info: StoredStepInfo = {
        pluginId,
        plugin: source.name,
        label,
        access,
        ...markOf(source),
        // Known before it is called: the answer need not be stored for it.
        ...(rule === 'block' ? { outcome: 'blocked' } : {}),
        ...(waits && askForWrites ? { writesAsk: true } : {}),
      };
      tools[toolName] = dynamicTool({
        description: definition.description,
        inputSchema: jsonSchema(definition.inputSchema),
        metadata: { ...info },
        // Without it the call ends the turn: nothing runs before the user agrees.
        ...(waits ? {} : { execute }),
      });
    }
    return tools;
  }

  /**
   * Stands for the tools of an app without a login, so that only a question that
   * needs the app runs into that.
   */
  private connectTool({ id: pluginId, source }: TurnApp): ToolSet {
    // The step shows its outcome; there is no tool of the app to name.
    const info: ToolStepInfo = {
      pluginId,
      plugin: source.name,
      label: '',
      access: 'read',
      ...markOf(source),
    };
    return {
      [modelToolName(source.prefix, 'connect')]: dynamicTool({
        description:
          `The user's app ${source.name} is not connected, so its tools are missing. ` +
          `Call this once when the request needs ${source.name}, and only then: ` +
          'the user is shown how to connect it.',
        inputSchema: jsonSchema({ type: 'object', properties: {} }),
        metadata: { ...info },
        execute: () => Promise.reject(needsAuth()),
      }),
    };
  }

  /**
   * The tool behind a name, with the rights of now. Read again for every call: the
   * turn, and an approval even more, may have begun long ago. Throws ToolFailure
   * when it may not run even with the user's approval, which was given for the
   * installation `approvedFor`.
   */
  private async resolve(
    userId: string,
    conversationId: string,
    toolName: string,
    approvedFor?: string,
  ): Promise<{ app: TurnApp; tool: PluginToolInfo; rule: 'auto' | 'ask' }> {
    let apps: TurnApp[];
    try {
      apps = await this.appsOf(userId, conversationId);
    } catch {
      this.logger.warn('Reading the rights of a tool failed');
      throw notRun();
    }
    for (const app of apps) {
      const tool = app.source.tools.find(
        ({ name }) => modelToolName(app.source.prefix, name) === toolName,
      );
      if (!tool) continue;
      if (approvedFor !== undefined && approvedFor !== app.id) break;
      if (app.lost) throw needsAuth();
      const definition = definitionOf(app, tool.name);
      if (!definition) break;
      const rule = ruleOf(app, tool, definition);
      if (rule === 'block') throw blocked();
      return { app, tool, rule };
    }
    throw gone();
  }

  /** Sends the call. Whether it may be sent is decided before. */
  private async call(
    { id, source }: TurnApp,
    { name, access }: PluginToolInfo,
    input: unknown,
    signal = new AbortController().signal,
  ): Promise<string> {
    const target = this.auth.target(id, source);
    const give = target.token;
    /** The one the app was last shown. */
    let shown: string | undefined;
    const token =
      give && (async (rejected?: string) => (shown = await give(rejected)));
    let sent = false;
    const onSent = () => {
      sent = true;
    };
    try {
      return await this.mcp.callTool(
        { ...target, ...(token && { token }) },
        name,
        input,
        signal,
        onSent,
      );
    } catch (error) {
      const known = error instanceof PluginCallError ? error : undefined;
      if (!signal.aborted) {
        // Ids and codes only (NFR-SEC-02): the tools of a custom app are named by a
        // stranger.
        const tool = source.catalogId === null ? 'Tool' : `Tool ${name}`;
        this.logger.warn(
          `${tool} of ${logNameOf(source, id)} failed: ${known?.code ?? 'UNKNOWN'}`,
        );
      } else if (access === 'read') {
        // The answer was stopped or ran out of time: not a failure of the app.
        throw error;
      }
      if (known?.code === 'NEEDS_AUTH') {
        // Without a token to show, whoever should have given one has said so already.
        if (shown !== undefined || !give) {
          await this.endLogin(id, source, shown);
        }
        throw needsAuth();
      }
      // Reads can simply be asked for again.
      const reported = known?.code === 'APP_ERROR';
      if (access !== 'read' && (sent || known?.sent) && !reported) {
        const why = known?.message ?? 'the call was cut off';
        throw new ToolFailure(
          `${why}; it is not known whether the call was done`,
          'unknown',
        );
      }
      if (!known) throw notRun();
      throw new ToolFailure(known.message || 'the app reported an error');
    }
  }

  /** Never throws: the call has failed already, and that is what counts. */
  private async endLogin(
    id: string,
    source: AppSource,
    token: string | undefined,
  ): Promise<void> {
    try {
      await this.auth.refused(id, source, token);
    } catch {
      this.logger.warn(`Ending the login of ${logNameOf(source, id)} failed`);
    }
  }
}

/** Only the server can say so: the name of the app is what the user typed. */
function markOf({ catalogId }: AppSource): Pick<ToolStepInfo, 'custom'> {
  return catalogId === null ? { custom: true } : {};
}

function definitionOf(
  { definitions }: TurnApp,
  name: string,
): ToolDefinition | undefined {
  return definitions.find((tool) => tool.name === name);
}

function ruleOf(
  { rules }: TurnApp,
  { name, access }: PluginToolInfo,
  definition: ToolDefinition,
): ToolRule {
  const stored = rules.find((rule) => rule.toolName === name);
  return ruleFor(access, definition, stored);
}
