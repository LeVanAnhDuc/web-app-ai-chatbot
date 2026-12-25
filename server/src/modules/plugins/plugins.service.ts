import { Injectable, Logger } from '@nestjs/common';
import { PLUGINS_MAX } from '@ai-chatbot/shared';
import type {
  CatalogPlugin,
  InstalledPlugin,
  InstalledPluginDetail,
} from '@ai-chatbot/shared';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import type { Prisma, UserPlugin } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { cut } from '../../common/text/storable.js';
import { McpClientService, PluginCallError } from './mcp-client.service.js';
import type { ToolDefinition } from './mcp-client.service.js';
import type { PluginPackage } from './package-loader.js';
import { PackagesService } from './packages.service.js';

function unreachable(): ApiException {
  return new ApiException(502, { code: 'PLUGIN_UNREACHABLE' });
}

/** The tool definitions can be large and no view of an app shows them. */
const NO_TOOLS = { tools: true } as const;
/** When the app was connected, for its view. The secret is not read. */
const LOGIN = { credential: { select: { connectedAt: true } } } as const;

function hostOf(pkg: PluginPackage): string {
  return new URL(pkg.url).hostname;
}

type StoredApp = Omit<UserPlugin, 'tools'> & {
  credential: { connectedAt: Date } | null;
};

/** Why an app gave no tools. */
type FetchFailure = PluginCallError['code'] | 'NO_TOOLS' | 'TOOLS_TOO_LARGE';

/**
 * Definitions go to the model with every call of every turn, outside the context
 * budget. Characters; schemas and the total are measured as JSON.
 */
const DESCRIPTION_MAX = 8_000;
const SCHEMA_MAX = 16_000;
const DEFINITIONS_MAX = 60_000;
/** An app that failed is left alone this long. */
const RETRY_REFRESH_MS = 10 * 60 * 1000;
/** Definitions younger than this are not read again when the app's page opens. */
const FRESH_MS = 10 * 60 * 1000;

/**
 * Every method that starts from a request takes `userId`: another user's app looks
 * like an unknown one. `refreshTools` trusts its caller.
 */
@Injectable()
export class PluginsService {
  private readonly logger = new Logger(PluginsService.name);
  /** When an app may be refreshed again; Infinity while a refresh runs. */
  private readonly refreshAfter = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly packages: PackagesService,
    private readonly mcp: McpClientService,
  ) {}

  async catalog(userId: string): Promise<CatalogPlugin[]> {
    const rows = await this.prisma.userPlugin.findMany({
      where: { userId },
      select: { id: true, catalogId: true },
    });
    const installed = new Map(rows.map((row) => [row.catalogId, row.id]));
    return this.packages.list().map((pkg) => ({
      id: pkg.id,
      name: pkg.name,
      description: pkg.description,
      about: pkg.about,
      host: hostOf(pkg),
      auth: pkg.auth,
      tools: pkg.tools,
      installedId: installed.get(pkg.id) ?? null,
    }));
  }

  /** All of them, by name: PLUGINS_MAX bounds the list, so it is not paged. */
  async list(userId: string): Promise<InstalledPlugin[]> {
    const rows = await this.prisma.userPlugin.findMany({
      where: { userId },
      omit: NO_TOOLS,
      include: LOGIN,
    });
    return rows
      .map((row) => this.view(row))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Also refreshes the definitions for the next look: this answer has the stored
   * ones, so the page never waits for the app.
   */
  async read(
    userId: string,
    id: string,
  ): Promise<InstalledPluginDetail | null> {
    const row = await this.prisma.userPlugin.findFirst({
      where: { id, userId },
      include: LOGIN,
    });
    if (!row) return null;
    const pkg = this.packageOf(row);
    if (pkg && Date.now() - row.toolsAt.getTime() >= FRESH_MS) {
      this.refreshTools(row.id, pkg);
    }
    const stored = new Set(
      (row.tools as unknown as ToolDefinition[]).map((tool) => tool.name),
    );
    return {
      ...this.view(row),
      about: pkg?.about ?? '',
      // No rights are worked out yet, so none is claimed.
      tools:
        pkg?.tools
          .filter((tool) => stored.has(tool.name))
          .map((tool) => ({ ...tool, rule: null })) ?? [],
    };
  }

  /** `created` is false when the app was already installed. */
  async install(
    userId: string,
    catalogId: string,
  ): Promise<{ plugin: InstalledPlugin; created: boolean }> {
    const pkg = this.packages.find(catalogId);
    if (!pkg) throw notFound();

    const where = { userId, catalogId };
    const existing = await this.prisma.userPlugin.findFirst({
      where,
      omit: NO_TOOLS,
      include: LOGIN,
    });
    if (existing) return { plugin: this.view(existing), created: false };

    // Outside the transaction: an app may take long to answer.
    const tools = await this.fetchTools(pkg);
    if (typeof tools === 'string') {
      this.logFailure('Install', pkg, tools);
      throw unreachable();
    }

    return this.prisma.$transaction(async (tx) => {
      // Serialises this user's installs, so neither the limit nor the package
      // can be taken twice. NO KEY: a new chat of the user is not blocked.
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
      const raced = await tx.userPlugin.findFirst({
        where,
        omit: NO_TOOLS,
        include: LOGIN,
      });
      if (raced) return { plugin: this.view(raced), created: false };
      if ((await tx.userPlugin.count({ where: { userId } })) >= PLUGINS_MAX) {
        throw new ApiException(409, { code: 'LIMIT_REACHED' });
      }
      const row = await tx.userPlugin.create({
        data: {
          ...where,
          name: pkg.name,
          tools: tools as unknown as Prisma.InputJsonValue,
          toolsAt: new Date(),
        },
        omit: NO_TOOLS,
        include: LOGIN,
      });
      return { plugin: this.view(row), created: true };
    });
  }

  /** Null when the app is not the user's. */
  async setEnabled(
    userId: string,
    id: string,
    enabled: boolean,
  ): Promise<InstalledPlugin | null> {
    const { count } = await this.prisma.userPlugin.updateMany({
      where: { id, userId },
      data: { enabled },
    });
    if (count === 0) return null;
    const row = await this.prisma.userPlugin.findFirst({
      where: { id, userId },
      omit: NO_TOOLS,
      include: LOGIN,
    });
    return row && this.view(row);
  }

  /** False when the app is not the user's. */
  async remove(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.userPlugin.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }

  /**
   * Reads the definitions of an installed app again, in the background and once at
   * a time per app. When that fails the stored ones stay, and the next try has to
   * wait: every turn and every look at the app's page asks for one.
   */
  refreshTools(id: string, pkg: PluginPackage): void {
    if (Date.now() < (this.refreshAfter.get(id) ?? 0)) return;
    this.refreshAfter.set(id, Infinity);
    void this.storeTools(id, pkg)
      .catch(() => 'UNKNOWN' as const)
      .then((failure) => {
        if (!failure) {
          this.refreshAfter.delete(id);
          return;
        }
        this.refreshAfter.set(id, Date.now() + RETRY_REFRESH_MS);
        this.logFailure('Refresh', pkg, failure);
      });
  }

  /** Undefined when it went well. */
  private async storeTools(
    id: string,
    pkg: PluginPackage,
  ): Promise<FetchFailure | undefined> {
    const tools = await this.fetchTools(pkg);
    if (typeof tools === 'string') return tools;
    // Not `update`: the app may have been removed meanwhile.
    await this.prisma.userPlugin.updateMany({
      where: { id },
      data: {
        tools: tools as unknown as Prisma.InputJsonValue,
        toolsAt: new Date(),
      },
    });
    return undefined;
  }

  /** The tools of the package that the app really has; at least one. */
  private async fetchTools(
    pkg: PluginPackage,
  ): Promise<ToolDefinition[] | FetchFailure> {
    let offered: ToolDefinition[];
    try {
      offered = await this.mcp.listTools(pkg.url);
    } catch (error) {
      if (!(error instanceof PluginCallError)) throw error;
      return error.code;
    }
    const tools = pkg.tools.flatMap(({ name }) => {
      const tool = offered.find((t) => t.name === name);
      return tool
        ? { ...tool, description: cut(tool.description, DESCRIPTION_MAX) }
        : [];
    });
    if (tools.length === 0) return 'NO_TOOLS';
    const sizeOf = (value: unknown) => JSON.stringify(value).length;
    return tools.some((tool) => sizeOf(tool.inputSchema) > SCHEMA_MAX) ||
      sizeOf(tools) > DEFINITIONS_MAX
      ? 'TOOLS_TOO_LARGE'
      : tools;
  }

  /** Logs ids and codes only: the message and address stay out (NFR-SEC-02). */
  private logFailure(
    what: 'Install' | 'Refresh',
    pkg: PluginPackage,
    code: FetchFailure | 'UNKNOWN',
  ): void {
    this.logger.warn(`${what} of ${pkg.id} failed: ${code}`);
  }

  private packageOf(row: StoredApp): PluginPackage | null {
    return row.catalogId ? this.packages.find(row.catalogId) : null;
  }

  /** The package wins over the row: an installed app follows the repo. */
  private view(row: StoredApp): InstalledPlugin {
    const pkg = this.packageOf(row);
    return {
      id: row.id,
      catalogId: row.catalogId,
      name: pkg?.name ?? row.name,
      description: pkg?.description ?? '',
      host: pkg ? hostOf(pkg) : '',
      enabled: row.enabled,
      status: row.status,
      supported: pkg !== null,
      auth: pkg?.auth ?? 'none',
      connectedAt: row.credential?.connectedAt.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
