import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { dynamicTool, jsonSchema } from 'ai';
import type { ToolSet } from 'ai';
import { TURN_TOOLS_MAX } from '@ai-chatbot/shared';
import type { ToolStepInfo } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { McpClientService, PluginCallError } from './mcp-client.service.js';
import type { ToolDefinition } from './mcp-client.service.js';
import type { PluginPackage } from './package-loader.js';
import { PackagesService } from './packages.service.js';
import { PluginAuthService } from './plugin-auth.service.js';
import { PluginsService } from './plugins.service.js';

/** What the providers accept as the name of a tool. */
const NAME_MAX = 64;
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

/** The apps of one turn: their tools, and their names for the system prompt. */
export interface TurnTools {
  tools: ToolSet;
  names: string[];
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
 * The model and the user are shown `toString()` of what a tool throws: without a
 * name that is the message alone.
 */
class ToolFailure extends Error {
  override readonly name = '';
}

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
   * not exist; after that the stored ones do.
   */
  async forTurn(
    userId: string,
    conversationId: string,
    pluginsOff: string[] = [],
  ): Promise<TurnTools | undefined> {
    // Before the apps are read: a doubled first message may be creating the
    // conversation right now, and what it stores must not be missed.
    const fromRequest =
      pluginsOff.length > 0 && !(await this.exists(userId, conversationId));
    const off = new Set(
      fromRequest ? pluginsOff.map((id) => id.toLowerCase()) : [],
    );
    const rows = await this.prisma.userPlugin.findMany({
      where: {
        userId,
        enabled: true,
        status: 'ready',
        catalogId: { in: this.packages.list().map((pkg) => pkg.id) },
        conversationsOff: { none: { conversationId } },
      },
      select: { id: true, catalogId: true, tools: true, toolsAt: true },
      orderBy: { catalogId: 'asc' },
    });

    const tools: ToolSet = {};
    const names: string[] = [];
    const outdated: [string, PluginPackage][] = [];
    for (const row of rows) {
      if (off.has(row.id)) continue;
      const pkg = this.packages.find(row.catalogId!)!;
      const offered = this.toolsOf(
        row.id,
        pkg,
        row.tools as unknown as ToolDefinition[],
      );
      if (Object.keys(offered).length > 0) names.push(pkg.name);
      Object.assign(tools, offered);
      if (Date.now() - row.toolsAt.getTime() > REFRESH_AFTER_MS) {
        outdated.push([row.id, pkg]);
      }
    }
    if (Object.keys(tools).length > TURN_TOOLS_MAX) {
      throw new ApiException(400, { code: 'PLUGIN_TOO_MANY_TOOLS' });
    }
    for (const [id, pkg] of outdated) this.plugins.refreshTools(id, pkg);
    return names.length > 0 ? { tools, names } : undefined;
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
  private toolsOf(
    pluginId: string,
    pkg: PluginPackage,
    stored: ToolDefinition[],
  ): ToolSet {
    const tools: ToolSet = {};
    for (const { name, label, access } of pkg.tools) {
      const definition = stored.find((tool) => tool.name === name);
      if (!definition) continue;
      // From the package, never from the app: the user trusts these words.
      const info: ToolStepInfo = { pluginId, plugin: pkg.name, label, access };
      tools[modelToolName(pkg.id, name)] = dynamicTool({
        description: definition.description,
        inputSchema: jsonSchema(definition.inputSchema),
        metadata: { ...info },
        execute: (input, { abortSignal }) =>
          this.run(pluginId, pkg, name, input, abortSignal),
      });
    }
    return tools;
  }

  private async run(
    pluginId: string,
    pkg: PluginPackage,
    tool: string,
    input: unknown,
    signal = new AbortController().signal,
  ): Promise<string> {
    try {
      const target = this.auth.target(pluginId, pkg);
      return await this.mcp.callTool(target, tool, input, signal);
    } catch (error) {
      // The answer was stopped or ran out of time: not a failure of the app.
      if (signal.aborted) throw error;
      const known = error instanceof PluginCallError ? error : undefined;
      // Ids and codes only (NFR-SEC-02).
      this.logger.warn(
        `Tool ${tool} of ${pkg.id} failed: ${known?.code ?? 'UNKNOWN'}`,
      );
      throw new ToolFailure(
        known
          ? known.message || 'the app reported an error'
          : 'the tool could not be run',
      );
    }
  }
}
