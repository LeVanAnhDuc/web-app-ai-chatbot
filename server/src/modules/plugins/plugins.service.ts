import { Injectable, Logger } from '@nestjs/common';
import type {
  ApiErrorBody,
  CatalogPlugin,
  InstalledPlugin,
  InstalledPluginDetail,
  InstallResult,
  PluginSkillInfo,
  PluginToolInfo,
  ToolRule,
} from '@ai-chatbot/shared';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import type { Prisma, UserPlugin } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import {
  customSource,
  logNameOf,
  packageSource,
  sourceOf,
} from './app-source.js';
import type { AppSource, StoredSource } from './app-source.js';
import { claimApp, fetchTools, lockApp } from './installed-app.js';
import type { FetchFailure } from './installed-app.js';
import { McpClientService } from './mcp-client.service.js';
import type { ToolDefinition } from './mcp-client.service.js';
import { PackagesService } from './packages.service.js';
import { PluginAuthService } from './plugin-auth.service.js';
import { fingerprintOf, ruleFor } from './tool-rules.js';

function unreachable(): ApiException {
  return new ApiException(502, { code: 'PLUGIN_UNREACHABLE' });
}

/**
 * Why an address could not be added. An internal one and one where nobody answers
 * both end as `unreachable()`, so nobody can explore our network with this.
 */
function refusal(failure: FetchFailure): ApiException {
  switch (failure) {
    case 'UNREACHABLE':
    case 'TIMEOUT':
      return unreachable();
    case 'TOOLS_LIMIT':
      return new ApiException(400, { code: 'PLUGIN_TOOLS_LIMIT' });
    default:
      return new ApiException(502, { code: 'PLUGIN_NOT_MCP' });
  }
}

function isUnsupported(error: unknown): boolean {
  if (!(error instanceof ApiException)) return false;
  const { code } = error.getResponse() as ApiErrorBody;
  return code === 'PLUGIN_AUTH_UNSUPPORTED';
}

/** The tool definitions can be large and no view of an app shows them. */
const NO_TOOLS = { tools: true } as const;
/** When the app was connected, for its view. The secret is not read. */
const LOGIN = { credential: { select: { connectedAt: true } } } as const;

function hostOf({ url }: { url: string }): string {
  return new URL(url).hostname;
}

/** Only packages have any. */
function skillsOf({ catalogId, skills }: AppSource): PluginSkillInfo[] {
  return skills.map(({ name, description }) => ({
    id: `${catalogId}:${name}`,
    description,
  }));
}

type StoredApp = Omit<UserPlugin, 'tools'> & {
  credential: { connectedAt: Date } | null;
};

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
    private readonly auth: PluginAuthService,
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
      skills: skillsOf(packageSource(pkg)),
      installedId: installed.get(pkg.id) ?? null,
    }));
  }

  /**
   * A skill of a package, `<package>:<name>`, as it is copied into a message; its
   * name there is the whole id. Null unless the user has the app switched on.
   */
  async skillFor(
    userId: string,
    id: string,
  ): Promise<{ name: string; instructions: string } | null> {
    const [catalogId = '', name] = id.split(':');
    const skill = this.packages
      .find(catalogId)
      ?.skills.find((s) => s.name === name);
    if (!skill) return null;
    const app = await this.prisma.userPlugin.findFirst({
      where: { userId, catalogId, enabled: true },
      select: { id: true },
    });
    return app && { name: id, instructions: skill.instructions };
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
      include: { ...LOGIN, toolRules: true },
    });
    if (!row) return null;
    const source = this.sourceOf(row);
    const isOld = Date.now() - row.toolsAt.getTime() >= FRESH_MS;
    if (source && row.status === 'ready' && isOld) {
      this.refreshTools(row.id, source);
    }
    const stored = row.tools as unknown as ToolDefinition[];
    return {
      ...this.view(row),
      about: source?.about ?? '',
      // Before the first login nothing was read: the page shows what the package
      // promises, and there is nothing yet to give a right to.
      tools:
        source?.tools.flatMap((tool) => {
          if (stored.length === 0) return { ...tool, rule: null };
          const definition = stored.find(({ name }) => name === tool.name);
          if (!definition) return [];
          const rule = row.toolRules.find((r) => r.toolName === tool.name);
          return { ...tool, rule: ruleFor(tool.access, definition, rule) };
        }) ?? [],
    };
  }

  /**
   * Stored with the fingerprint of the tool as it is now. Null when the app is not
   * the user's or has no such tool.
   */
  async setToolRule(
    userId: string,
    id: string,
    toolName: string,
    rule: ToolRule,
  ): Promise<(PluginToolInfo & { rule: ToolRule }) | null> {
    const row = await this.prisma.userPlugin.findFirst({
      where: { id, userId },
      include: LOGIN,
    });
    const source = row && this.sourceOf(row);
    const tool = source?.tools.find((t) => t.name === toolName);
    const definition = (row?.tools as unknown as ToolDefinition[])?.find(
      ({ name }) => name === toolName,
    );
    if (!tool || !definition) return null;
    const data = { rule, fingerprint: fingerprintOf(tool.access, definition) };
    try {
      await this.prisma.pluginToolRule.upsert({
        where: { pluginId_toolName: { pluginId: id, toolName } },
        create: { pluginId: id, toolName, ...data },
        update: data,
      });
    } catch (error) {
      // The app was removed since it was read.
      if ((error as { code?: unknown } | null)?.code === 'P2003') return null;
      throw error;
    }
    return { ...tool, rule };
  }

  /**
   * `created` is false when the app was already installed. An app that waits for a
   * login comes with the address of one.
   */
  async install(
    userId: string,
    catalogId: string,
  ): Promise<InstallResult & { created: boolean }> {
    const pkg = this.packages.find(catalogId);
    if (!pkg) throw notFound();

    const source = packageSource(pkg);
    const existing = await this.existing({ userId, catalogId });
    if (existing) return existing;
    if (source.auth === 'oauth') return this.installWithLogin(userId, source);

    // Outside the transaction: an app may take long to answer.
    const tools = await fetchTools(this.mcp, source, { url: source.url });
    if (typeof tools === 'string') {
      this.logFailure('Install', source.logName, tools);
      throw unreachable();
    }
    return this.installReady(userId, source, tools);
  }

  /**
   * An app the marketplace does not have; `url` comes from `parseCustomUrl`. The same
   * address again gives the app that is there, under the name it has.
   */
  async addCustom(
    userId: string,
    { name, url }: { name: string; url: string },
  ): Promise<InstallResult & { created: boolean }> {
    const existing = await this.existing({ userId, url });
    if (existing) return existing;

    const source = customSource({ name, url });
    // Whether it wants a login is found out, not asked.
    const target = { url, mayNeedLogin: true } as const;
    const tools = await fetchTools(this.mcp, source, target);
    if (tools === 'NEEDS_AUTH') return this.installWithLogin(userId, source);
    if (typeof tools === 'string') {
      this.logFailure('Install', source.logName, tools);
      throw refusal(tools);
    }
    return this.installReady(userId, source, tools);
  }

  /**
   * A new login; the one the app has stays until this one is finished. A custom app
   * that has no login is asked for its tools instead.
   */
  async connect(userId: string, id: string): Promise<InstallResult> {
    const row = await this.find(userId, id);
    return this.logIn(userId, this.loginSourceOf(row), row);
  }

  /** Keeps the tools, the rules and the switches. */
  async disconnect(userId: string, id: string): Promise<void> {
    const row = await this.find(userId, id);
    await this.auth.disconnect(id, this.loginSourceOf(row));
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
    const row = await this.prisma.userPlugin.findFirst({
      where: { id, userId },
      omit: NO_TOOLS,
      include: LOGIN,
    });
    if (!row) return false;
    const source = this.sourceOf(row);
    // Without its package nobody knows where a login may be revoked.
    if (source) return this.auth.uninstall(id, source);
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
  refreshTools(id: string, source: AppSource): void {
    if (Date.now() < (this.refreshAfter.get(id) ?? 0)) return;
    this.refreshAfter.set(id, Infinity);
    void this.storeTools(id, source)
      .catch(() => 'UNKNOWN' as const)
      .then((failure) => {
        if (!failure) {
          this.refreshAfter.delete(id);
          return;
        }
        this.refreshAfter.set(id, Date.now() + RETRY_REFRESH_MS);
        this.logFailure('Refresh', logNameOf(source, id), failure);
      });
  }

  /** Undefined when it went well. */
  private async storeTools(
    id: string,
    source: AppSource,
  ): Promise<FetchFailure | undefined> {
    const startedAt = new Date();
    const target = this.auth.target(id, source);
    const tools = await fetchTools(this.mcp, source, target);
    if (tools === 'NEEDS_AUTH') {
      // Not when the user has logged in again since: that also read the tools.
      await this.prisma.userPlugin.updateMany({
        where: { id, toolsAt: { lt: startedAt } },
        data: { status: 'needs_auth' },
      });
    }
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

  /** The answer to an install of an app the user has. */
  private async existing(
    where: { userId: string } & ({ catalogId: string } | { url: string }),
  ): Promise<(InstallResult & { created: false }) | undefined> {
    const row = await this.prisma.userPlugin.findFirst({
      where,
      omit: NO_TOOLS,
      include: LOGIN,
    });
    if (!row) return undefined;
    const source = this.sourceOf(row);
    return source?.auth === 'oauth' && row.status === 'needs_auth'
      ? { ...(await this.logIn(where.userId, source, row)), created: false }
      : { plugin: this.view(row), created: false };
  }

  /**
   * A custom app that offers no login may have answered 401 only once, so it is asked
   * for its tools again. Undefined when it still wants a login; the rules stay.
   */
  private async reopen(
    userId: string,
    { id, catalogId, url, name, credential }: StoredApp,
  ): Promise<InstallResult | undefined> {
    if (catalogId !== null || url === null || credential) return undefined;
    const source = customSource({ id, name, url });
    const target = { url, mayNeedLogin: true } as const;
    const tools = await fetchTools(this.mcp, source, target);
    if (typeof tools === 'string' && tools !== 'NEEDS_AUTH') {
      this.logFailure('Connect', logNameOf(source, id), tools);
      throw refusal(tools);
    }
    if (tools !== 'NEEDS_AUTH') {
      await this.prisma.$transaction(async (tx) => {
        await lockApp(tx, id);
        // A login that was finished meanwhile has read the tools too, and may see more.
        await tx.userPlugin.updateMany({
          where: { id, credential: null },
          data: {
            status: 'ready',
            tools: tools as unknown as Prisma.InputJsonValue,
            toolsAt: new Date(),
          },
        });
      });
    }
    const now = await this.find(userId, id);
    return tools !== 'NEEDS_AUTH' || now.credential
      ? { plugin: this.view(now) }
      : undefined;
  }

  private async installWithLogin(
    userId: string,
    source: AppSource,
  ): Promise<InstallResult & { created: true }> {
    // Of two parallel installs both say they created it: they share the row.
    const { pluginId, authorizationUrl } = await this.auth.begin(source, {
      userId,
    });
    const plugin = this.view(await this.find(userId, pluginId));
    return { plugin, authorizationUrl, created: true };
  }

  private async installReady(
    userId: string,
    source: AppSource,
    tools: ToolDefinition[],
  ): Promise<InstallResult & { created: boolean }> {
    const { id, created } = await this.prisma.$transaction((tx) =>
      claimApp(tx, userId, source, tools),
    );
    return { plugin: this.view(await this.find(userId, id)), created };
  }

  /** The app must be the user's. */
  private async find(userId: string, id: string): Promise<StoredApp> {
    const row = await this.prisma.userPlugin.findFirst({
      where: { id, userId },
      omit: NO_TOOLS,
      include: LOGIN,
    });
    if (!row) throw notFound();
    return row;
  }

  /**
   * The login comes first: an app may show its tools to anybody and want a login only
   * for its calls, so tools do not prove that it needs none.
   */
  private async logIn(
    userId: string,
    source: AppSource,
    row: StoredApp,
  ): Promise<InstallResult> {
    try {
      const { authorizationUrl } = await this.auth.begin(source, {
        id: row.id,
      });
      return { plugin: this.view(row), authorizationUrl };
    } catch (error) {
      const reopened = isUnsupported(error)
        ? await this.reopen(userId, row)
        : undefined;
      if (!reopened) throw error;
      return reopened;
    }
  }

  /** Refuses an app that has no login, or whose package is gone. */
  private loginSourceOf(row: StoredApp): AppSource {
    const source = this.sourceOf(row);
    if (source?.auth !== 'oauth') {
      throw new ApiException(400, { code: 'VALIDATION_FAILED' });
    }
    return source;
  }

  /** Logs ids and codes only: the message and address stay out (NFR-SEC-02). */
  private logFailure(
    what: 'Install' | 'Connect' | 'Refresh',
    app: string,
    code: FetchFailure | 'UNKNOWN',
  ): void {
    this.logger.warn(`${what} of ${app} failed: ${code}`);
  }

  private sourceOf(row: StoredSource): AppSource | null {
    return sourceOf(row, this.packages);
  }

  /** The package wins over the row: an installed app follows the repo. */
  private view(row: StoredApp): InstalledPlugin {
    const source = this.sourceOf(row);
    return {
      id: row.id,
      catalogId: row.catalogId,
      name: source?.name ?? row.name,
      description: source?.description ?? '',
      host: source ? hostOf(source) : '',
      enabled: row.enabled,
      status: row.status,
      supported: source !== null,
      auth: source?.auth ?? 'none',
      // An app that refused its login still has the old one stored.
      connectedAt:
        row.status === 'ready'
          ? (row.credential?.connectedAt.toISOString() ?? null)
          : null,
      createdAt: row.createdAt.toISOString(),
      skills: source ? skillsOf(source) : [],
    };
  }
}
