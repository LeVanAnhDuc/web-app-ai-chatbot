import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { dynamicTool, jsonSchema } from 'ai';
import type { ToolSet } from 'ai';
import { TURN_TOOLS_MAX } from '@ai-chatbot/shared';
import type { ToolOutcome, ToolRule, ToolStepInfo } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { McpClientService, PluginCallError } from './mcp-client.service.js';
import type { ToolDefinition } from './mcp-client.service.js';
import type { PluginPackage } from './package-loader.js';
import { PackagesService } from './packages.service.js';
import { PluginAuthService } from './plugin-auth.service.js';
import { PluginsService } from './plugins.service.js';
import { ruleFor } from './tool-rules.js';

type PackageTool = PluginPackage['tools'][number];

/** What the providers accept as the name of a tool. */
const NAME_MAX = 64;
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

/** The apps of one turn. */
export interface TurnTools {
  /**
   * A tool that asks has no `execute`; a blocked one and the one that stands for a
   * lost app always throw.
   */
  tools: ToolSet;
  /** The connected apps, for the system prompt. */
  names: string[];
  /** The apps that need a login. */
  lost: string[];
  /**
   * Runs a call the user approved, with the rights of now: throws ToolFailure when
   * the tool is blocked, or its app off, gone or lost.
   */
  run(toolName: string, input: unknown, signal: AbortSignal): Promise<string>;
}

/** An installed app as a turn sees it. */
interface TurnApp {
  id: string;
  pkg: PluginPackage;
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

/**
 * The model is told `toString()` of what a tool throws: without a name that is the
 * message alone. `outcome` is recorded on the step.
 */
export class ToolFailure extends Error {
  override readonly name = '';

  constructor(
    message: string,
    readonly outcome?: ToolOutcome,
  ) {
    super(message);
  }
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
const gone = () =>
  new ToolFailure('this tool can no longer be used here, so nothing was done');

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
   * runs without a question, whatever the user allowed.
   */
  async forTurn(
    userId: string,
    conversationId: string,
    pluginsOff: string[] = [],
    { askForWrites = false }: { askForWrites?: boolean } = {},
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

    const tools: ToolSet = {};
    const names: string[] = [];
    const lost: string[] = [];
    for (const app of apps) {
      const offered = app.lost
        ? this.connectTool(app)
        : this.toolsOf(app, askForWrites);
      if (Object.keys(offered).length === 0) continue;
      (app.lost ? lost : names).push(app.pkg.name);
      Object.assign(tools, offered);
    }
    if (Object.keys(tools).length > TURN_TOOLS_MAX) {
      throw new ApiException(400, { code: 'PLUGIN_TOO_MANY_TOOLS' });
    }
    for (const { id, pkg, lost: isLost, toolsAt } of apps) {
      if (!isLost && Date.now() - toolsAt.getTime() > REFRESH_AFTER_MS) {
        this.plugins.refreshTools(id, pkg);
      }
    }
    if (names.length + lost.length === 0) return undefined;
    return {
      tools,
      names,
      lost,
      run: (toolName, input, signal) =>
        this.runApproved(userId, conversationId, toolName, input, signal),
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
        catalogId: { in: this.packages.list().map((pkg) => pkg.id) },
        conversationsOff: { none: { conversationId } },
      },
      select: {
        id: true,
        catalogId: true,
        status: true,
        tools: true,
        toolsAt: true,
        toolRules: {
          select: { toolName: true, rule: true, fingerprint: true },
        },
      },
      orderBy: { catalogId: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      pkg: this.packages.find(row.catalogId!)!,
      lost: row.status === 'needs_auth',
      definitions: row.tools as unknown as ToolDefinition[],
      rules: row.toolRules,
      toolsAt: row.toolsAt,
    }));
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

  /** The tools the package lists and the app had when it was last asked. */
  private toolsOf(app: TurnApp, askForWrites: boolean): ToolSet {
    const { id: pluginId, pkg } = app;
    const tools: ToolSet = {};
    for (const tool of pkg.tools) {
      const { name, label, access } = tool;
      const definition = definitionOf(app, name);
      if (!definition) continue;
      const rule = ruleOf(app, tool, definition);
      const asks =
        rule === 'ask' ||
        (askForWrites && rule === 'auto' && access !== 'read');
      const execute = (
        input: unknown,
        { abortSignal }: { abortSignal?: AbortSignal },
      ) =>
        rule === 'block'
          ? Promise.reject(blocked())
          : this.call(app, tool, input, abortSignal);
      // From the package, never from the app: the user trusts these words.
      const info: ToolStepInfo = { pluginId, plugin: pkg.name, label, access };
      tools[modelToolName(pkg.id, name)] = dynamicTool({
        description: definition.description,
        inputSchema: jsonSchema(definition.inputSchema),
        metadata: { ...info },
        // Without it the call ends the turn: nothing runs before the user agrees.
        ...(asks ? {} : { execute }),
      });
    }
    return tools;
  }

  /**
   * Stands for the tools of an app without a login, so that only a question that
   * needs the app runs into that.
   */
  private connectTool({ id: pluginId, pkg }: TurnApp): ToolSet {
    // The step shows its outcome; there is no tool of the app to name.
    const info: ToolStepInfo = {
      pluginId,
      plugin: pkg.name,
      label: '',
      access: 'read',
    };
    return {
      [modelToolName(pkg.id, 'connect')]: dynamicTool({
        description:
          `The user's app ${pkg.name} is not connected, so its tools are missing. ` +
          `Call this once when the request needs ${pkg.name}, and only then: ` +
          'the user is shown how to connect it.',
        inputSchema: jsonSchema({ type: 'object', properties: {} }),
        metadata: { ...info },
        execute: () => Promise.reject(needsAuth()),
      }),
    };
  }

  private async runApproved(
    userId: string,
    conversationId: string,
    toolName: string,
    input: unknown,
    signal: AbortSignal,
  ): Promise<string> {
    // Read again: approving, and the calls before this one, took their time.
    for (const app of await this.appsOf(userId, conversationId)) {
      const tool = app.pkg.tools.find(
        ({ name }) => modelToolName(app.pkg.id, name) === toolName,
      );
      if (!tool) continue;
      if (app.lost) throw needsAuth();
      const definition = definitionOf(app, tool.name);
      if (!definition) break;
      if (ruleOf(app, tool, definition) === 'block') throw blocked();
      return this.call(app, tool, input, signal);
    }
    throw gone();
  }

  /** Sends the call. Whether it may be sent is decided before. */
  private async call(
    { id, pkg }: TurnApp,
    { name, access }: PackageTool,
    input: unknown,
    signal = new AbortController().signal,
  ): Promise<string> {
    const { url, token: give } = this.auth.target(id, pkg);
    /** The one the app was last shown. */
    let shown: string | undefined;
    const token =
      give && (async (rejected?: string) => (shown = await give(rejected)));
    try {
      return await this.mcp.callTool({ url, token }, name, input, signal);
    } catch (error) {
      // The answer was stopped or ran out of time: not a failure of the app.
      if (signal.aborted) throw error;
      const known = error instanceof PluginCallError ? error : undefined;
      // Ids and codes only (NFR-SEC-02).
      this.logger.warn(
        `Tool ${name} of ${pkg.id} failed: ${known?.code ?? 'UNKNOWN'}`,
      );
      if (!known) throw new ToolFailure('the tool could not be run');
      if (known.code === 'NEEDS_AUTH') {
        if (shown !== undefined) await this.endLogin(id, pkg, shown);
        throw needsAuth();
      }
      // Reads can simply be asked for again.
      if (access !== 'read' && known.sent && known.code !== 'APP_ERROR') {
        throw new ToolFailure(
          `${known.message}; it is not known whether the call was done`,
          'unknown',
        );
      }
      throw new ToolFailure(known.message || 'the app reported an error');
    }
  }

  /** Never throws: the call has failed already, and that is what counts. */
  private async endLogin(
    id: string,
    pkg: PluginPackage,
    token: string,
  ): Promise<void> {
    try {
      await this.auth.refused(id, pkg, token);
    } catch {
      this.logger.warn(`Ending the login of ${pkg.id} failed`);
    }
  }
}

function definitionOf(
  { definitions }: TurnApp,
  name: string,
): ToolDefinition | undefined {
  return definitions.find((tool) => tool.name === name);
}

function ruleOf(
  { rules }: TurnApp,
  { name, access }: PackageTool,
  definition: ToolDefinition,
): ToolRule {
  const stored = rules.find((rule) => rule.toolName === name);
  return ruleFor(access, definition, stored);
}
