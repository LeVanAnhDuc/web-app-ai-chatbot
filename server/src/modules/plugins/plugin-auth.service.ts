import { createHash, randomBytes } from 'node:crypto';
import { auth } from '@ai-sdk/mcp';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AuthCallbackResult } from '@ai-chatbot/shared';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { logNameOf, sourceOf } from './app-source.js';
import type { AppSource } from './app-source.js';
import { claimApp, fetchTools } from './installed-app.js';
import { McpClientService, PluginCallError } from './mcp-client.service.js';
import type { McpTarget } from './mcp-client.service.js';
import { LoginDiscovery } from './login-discovery.js';
import {
  assertOrigin,
  BeginProvider,
  FinishProvider,
  ForeignOriginError,
  RefreshProvider,
} from './oauth-provider.js';
import type {
  AllowedOrigins,
  AppLogin,
  PendingLogin,
  PinnedPlaces,
} from './oauth-provider.js';
import { createOutboundFetch } from './outbound-fetch.js';
import { PackagesService } from './packages.service.js';
import { SecretBox } from './secret-box.js';

const FLOW_MS = 10 * 60 * 1000;
/** For all requests of one login or one refresh together. */
const AUTH_MS = 30_000;
const REVOKE_MS = 5_000;
/** A token this close to its end is refreshed before it is used. */
const REFRESH_BEFORE_MS = 60_000;

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

const needsAuth = () =>
  new PluginCallError('NEEDS_AUTH', 'the user has to log in to the app again');

/**
 * Where the requests about the login of an app may go: what its package says, or for a
 * custom app what was pinned when the login began.
 */
const originsOf = (
  { url, authOrigins }: AppSource,
  { origins = [] }: PinnedPlaces,
): ReadonlySet<string> =>
  new Set([url, ...(authOrigins ?? origins)].map((u) => new URL(u).origin));

/**
 * The logins of the users to their apps (ADR-0018). An access token leaves this
 * service only through `accessToken`, for the header of a request to the app; besides
 * that it is only sent to the auth server, to revoke it. A refresh token only ever goes
 * to the auth server. Errors of the MCP library may quote tokens, so none is ever logged
 * or passed on.
 */
@Injectable()
export class PluginAuthService {
  private readonly logger = new Logger(PluginAuthService.name);
  private readonly outbound: typeof fetch;
  /** For the question whether anybody answers there, which may be by a redirect. */
  private readonly knock: typeof fetch;
  private readonly redirectUrl: string;
  /**
   * One refresh at a time per app: a refresh token often works once, and using it
   * again can end the whole login.
   */
  private readonly refreshing = new Map<string, Promise<string>>();
  /**
   * For every `finish` that runs, the apps disconnected since it began: its flow is
   * already gone from the database, so nothing there can cancel it.
   */
  private readonly finishing = new Set<Set<string>>();

  constructor(
    @Inject(ENV) env: Env,
    private readonly prisma: PrismaService,
    private readonly packages: PackagesService,
    private readonly mcp: McpClientService,
    private readonly box: SecretBox,
  ) {
    const allowLoopback = env.NODE_ENV === 'test';
    this.outbound = createOutboundFetch({ allowLoopback });
    this.knock = createOutboundFetch({ allowLoopback, redirect: 'manual' });
    this.redirectUrl = `${env.CLIENT_ORIGIN}/plugins/callback`;
  }

  /** How to call an installed app, with its login when it has one. */
  target(pluginId: string, source: AppSource): McpTarget {
    if (source.auth === 'none') {
      // A package says whether it has a login; a custom app may want one later.
      return source.catalogId === null
        ? { url: source.url, mayNeedLogin: true }
        : { url: source.url };
    }
    return {
      url: source.url,
      token: (rejected) => this.accessToken(pluginId, source, rejected),
    };
  }

  /**
   * Finds the auth server, registers a client and stores the flow; with a `userId`
   * also the app, unless the user has it by now. Nothing is written when this throws
   * PLUGIN_UNREACHABLE or PLUGIN_AUTH_UNSUPPORTED, and a login the app already has
   * stays as it is.
   */
  async begin(
    source: AppSource,
    plugin: { id: string } | { userId: string },
  ): Promise<{ pluginId: string; authorizationUrl: string }> {
    const signal = AbortSignal.timeout(AUTH_MS);
    const allowed = source.authOrigins ? originsOf(source, {}) : null;
    const send = this.fetchFor(allowed, signal);
    const discovery = source.authOrigins ? undefined : new LoginDiscovery();
    let pinned: PinnedPlaces | undefined;
    const pin = async () => {
      pinned = await discovery?.pin(source.url, async (origin) => {
        const response = await this.knock(origin, { method: 'HEAD', signal });
        await response.body?.cancel();
      });
    };
    const state = randomBytes(32).toString('base64url');
    const provider = new BeginProvider(this.redirectUrl, allowed, state, pin);
    try {
      await auth(provider, {
        serverUrl: source.url,
        fetchFn: discovery ? discovery.watch(send) : send,
      });
    } catch (error) {
      const what = 'Starting a login';
      const id = 'id' in plugin ? plugin.id : undefined;
      if (discovery?.isUnsupported) {
        this.logFailure(what, source, id, 'AUTH_UNSUPPORTED');
        throw new ApiException(502, { code: 'PLUGIN_AUTH_UNSUPPORTED' });
      }
      this.logFailure(
        what,
        source,
        id,
        error instanceof ForeignOriginError ? 'FOREIGN_ORIGIN' : 'UNREACHABLE',
      );
      throw new ApiException(502, { code: 'PLUGIN_UNREACHABLE' });
    }
    const pending: PendingLogin = {
      ...provider.pending,
      ...pinned,
    };

    const pluginId = await this.prisma.$transaction(async (tx) => {
      let id: string;
      if ('id' in plugin) {
        id = plugin.id;
        if (!(await lockApp(tx, id))) throw notFound();
      } else {
        id = (await claimApp(tx, plugin.userId, source)).id;
      }
      const now = Date.now();
      await tx.pluginAuthFlow.deleteMany({
        where: { pluginId: id, expiresAt: { lte: new Date(now) } },
      });
      await tx.pluginAuthFlow.create({
        data: {
          stateHash: sha256(state),
          pluginId: id,
          secret: this.box.seal(id, pending),
          expiresAt: new Date(now + FLOW_MS),
        },
      });
      return id;
    });
    return { pluginId, authorizationUrl: provider.authorizationUrl!.href };
  }

  /** The app is `ready` only after its tools were read with the new login. */
  async finish(
    userId: string,
    input: { state: string; code?: string; iss?: string; error?: string },
  ): Promise<AuthCallbackResult> {
    const disconnected = new Set<string>();
    this.finishing.add(disconnected);
    try {
      return await this.finishFlow(userId, input, disconnected);
    } finally {
      this.finishing.delete(disconnected);
    }
  }

  /**
   * Refreshed when it expires within 60 s. `rejected`: the token the app just
   * refused. Throws PluginCallError NEEDS_AUTH, and the app then says so too, or
   * UNREACHABLE, which leaves the login alone.
   */
  async accessToken(
    pluginId: string,
    source: AppSource,
    rejected?: string,
  ): Promise<string> {
    for (;;) {
      const running = this.refreshing.get(pluginId);
      if (!running) break;
      const token = await running;
      // It may have begun before the app refused that token.
      if (token !== rejected) return token;
    }
    const started = this.currentToken(pluginId, source, rejected).finally(() =>
      this.refreshing.delete(pluginId),
    );
    this.refreshing.set(pluginId, started);
    return started;
  }

  /**
   * The app refused this token on a call that is not sent again: its login ends,
   * unless another one, or a refreshed token, has taken its place. Without a token the
   * app had no login so far, and wants one now.
   */
  async refused(
    pluginId: string,
    source: AppSource,
    token: string | undefined,
  ): Promise<void> {
    if (token === undefined) {
      await this.forget(pluginId, undefined);
      return;
    }
    await this.refreshing.get(pluginId)?.catch(() => undefined);
    const { secret, login } = await this.read(pluginId);
    if (login?.tokens.access_token !== token) return;
    if (await this.forget(pluginId, secret)) {
      this.revokeSealed(pluginId, source, secret);
    }
  }

  /** Forgets the token and every login in progress, then revokes in the background. */
  async disconnect(pluginId: string, source: AppSource): Promise<void> {
    const secret = await this.prisma.$transaction(async (tx) => {
      await lockApp(tx, pluginId);
      await tx.pluginAuthFlow.deleteMany({ where: { pluginId } });
      // After the flows are gone: a login that took its flow before that is running
      // by now, and none can start later. With the lock held, so it is either
      // stored already or not at all.
      for (const disconnected of this.finishing) disconnected.add(pluginId);
      await tx.userPlugin.updateMany({
        where: { id: pluginId },
        data: { status: 'needs_auth' },
      });
      return takeSecret(tx, pluginId);
    });
    this.revokeSealed(pluginId, source, secret);
  }

  /** Deletes the app with its login, then revokes that. False when it was gone. */
  async uninstall(pluginId: string, source: AppSource): Promise<boolean> {
    const { removed, secret } = await this.prisma.$transaction(async (tx) => {
      const found = await lockApp(tx, pluginId);
      const taken = await takeSecret(tx, pluginId);
      await tx.userPlugin.deleteMany({ where: { id: pluginId } });
      return { removed: found, secret: taken };
    });
    this.revokeSealed(pluginId, source, secret);
    return removed;
  }

  private async finishFlow(
    userId: string,
    input: { state: string; code?: string; iss?: string; error?: string },
    disconnected: ReadonlySet<string>,
  ): Promise<AuthCallbackResult> {
    // One statement: a flow is used once, and that of someone else stays theirs.
    // The time is a parameter, not now(): Prisma sends dates without a zone, so they
    // only compare with one it sent too when the database is not set to UTC.
    const [flow] = await this.prisma.$queryRaw<
      {
        pluginId: string;
        secret: string;
        catalogId: string | null;
        name: string;
        url: string | null;
      }[]
    >`
      DELETE FROM "PluginAuthFlow" f USING "UserPlugin" p
      WHERE f."stateHash" = ${sha256(input.state)}
        AND f."expiresAt" > ${new Date()}::timestamptz
        AND p.id = f."pluginId"
        AND p."userId" = ${userId}::uuid
      RETURNING f."pluginId", f.secret, p."catalogId", p.name, p.url`;
    if (!flow) throw new ApiException(400, { code: 'PLUGIN_AUTH_EXPIRED' });

    const { pluginId } = flow;
    if (input.error === 'access_denied') return { pluginId, result: 'denied' };
    const source = sourceOf(
      { ...flow, id: pluginId, status: 'needs_auth', credential: null },
      this.packages,
    );
    const pending = this.box.open<PendingLogin>(pluginId, flow.secret);
    if (!source || !pending) return { pluginId, result: 'failed' };

    const failure = await this.connect(
      pluginId,
      source,
      pending,
      input,
      disconnected,
    );
    if (failure) this.logFailure('Login', source, pluginId, failure);
    return { pluginId, result: failure ? 'failed' : 'connected' };
  }

  /** Exchanges the code and stores what it gave. Undefined when it went well. */
  private async connect(
    pluginId: string,
    source: AppSource,
    pending: PendingLogin,
    { code, iss, error }: { code?: string; iss?: string; error?: string },
    disconnected: ReadonlySet<string>,
  ): Promise<string | undefined> {
    if (error !== undefined || !code) return 'REFUSED';
    const allowed = originsOf(source, pending);
    const provider = new FinishProvider(this.redirectUrl, allowed, pending);
    try {
      await auth(provider, {
        serverUrl: source.url,
        authorizationCode: code,
        callbackIssuer: iss,
        fetchFn: this.fetchFor(allowed, AbortSignal.timeout(AUTH_MS)),
      });
    } catch {
      return 'EXCHANGE';
    }
    const login = provider.login!;

    let stored = false;
    let replaced: string | undefined;
    try {
      const tools = await fetchTools(this.mcp, source, {
        url: source.url,
        token: async (rejected) => {
          if (rejected) throw needsAuth();
          return login.tokens.access_token;
        },
      });
      if (typeof tools === 'string') return tools;

      const secret = this.box.seal(pluginId, login);
      const connectedAt = new Date();
      stored = await this.prisma.$transaction(async (tx) => {
        if (!(await lockApp(tx, pluginId))) return false;
        if (disconnected.has(pluginId)) return false;
        replaced = await takeSecret(tx, pluginId);
        await tx.pluginCredential.create({
          data: { pluginId, secret, connectedAt },
        });
        await tx.userPlugin.updateMany({
          where: { id: pluginId },
          data: {
            status: 'ready',
            tools: tools as unknown as Prisma.InputJsonValue,
            toolsAt: connectedAt,
          },
        });
        return true;
      });
      if (!stored) return 'CANCELLED';
      this.revokeSealed(pluginId, source, replaced);
      return undefined;
    } finally {
      if (!stored) this.revoke(pluginId, source, login);
    }
  }

  private async currentToken(
    pluginId: string,
    source: AppSource,
    rejected: string | undefined,
  ): Promise<string> {
    const { secret, login } = await this.read(pluginId);
    if (login && isUsable(login, rejected)) return login.tokens.access_token;

    const renewed = login
      ? await this.renew(pluginId, source, login)
      : 'REFUSED';
    if (typeof renewed === 'string') {
      if (await this.forget(pluginId, secret)) {
        // Nobody refused it where it was given, so it is still good there.
        if (renewed === 'MOVED') this.revokeSealed(pluginId, source, secret);
        throw needsAuth();
      }
    } else {
      // Only over the login it came from: that may be gone or replaced by now.
      const { count } = await this.prisma.pluginCredential.updateMany({
        where: { pluginId, secret },
        data: { secret: this.box.seal(pluginId, renewed) },
      });
      if (count > 0) return renewed.tokens.access_token;
      this.revoke(pluginId, source, renewed);
    }
    const now = await this.read(pluginId);
    if (!now.login) throw needsAuth();
    return now.login.tokens.access_token;
  }

  private async read(
    pluginId: string,
  ): Promise<{ secret?: string; login: AppLogin | null }> {
    const row = await this.prisma.pluginCredential.findUnique({
      where: { pluginId },
    });
    return {
      secret: row?.secret,
      login: row && this.box.open<AppLogin>(pluginId, row.secret),
    };
  }

  /**
   * REFUSED by the auth server, or MOVED when a custom app names another one: both are
   * final.
   */
  private async renew(
    pluginId: string,
    source: AppSource,
    login: AppLogin,
  ): Promise<AppLogin | 'REFUSED' | 'MOVED'> {
    if (!login.tokens.refresh_token) return 'REFUSED';
    // The library does not tell a refusal it does not know from a server that is
    // down, so the answer itself is looked at.
    let refused = false;
    const allowed = originsOf(source, login);
    const pinned = this.fetchFor(allowed, AbortSignal.timeout(AUTH_MS));
    const discovery = source.authOrigins ? undefined : new LoginDiscovery();
    const send = discovery ? discovery.watch(pinned) : pinned;
    const provider = new RefreshProvider(this.redirectUrl, allowed, login);
    try {
      await auth(provider, {
        serverUrl: source.url,
        fetchFn: async (input, init) => {
          const response = await send(input, init);
          if (isRefresh(init?.body)) refused = await isRefusal(response);
          return response;
        },
      });
    } catch {
      // Told apart below.
    }
    if (provider.login) return provider.login;
    const what = 'Token refresh';
    if (refused) {
      this.logFailure(what, source, pluginId, 'REFUSED');
      return 'REFUSED';
    }
    if (discovery?.hasMoved(login.client, source.url)) {
      this.logFailure(what, source, pluginId, 'FOREIGN_ORIGIN');
      return 'MOVED';
    }
    this.logFailure(what, source, pluginId, 'UNREACHABLE');
    throw new PluginCallError(
      'UNREACHABLE',
      'the login of the app could not be renewed right now',
    );
  }

  /**
   * Drops the login that did not work and marks the app. False when another one has
   * taken its place.
   */
  private forget(
    pluginId: string,
    secret: string | undefined,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await lockApp(tx, pluginId);
      if (secret !== undefined) {
        await tx.pluginCredential.deleteMany({ where: { pluginId, secret } });
      }
      if (await tx.pluginCredential.findUnique({ where: { pluginId } })) {
        return false;
      }
      await tx.userPlugin.updateMany({
        where: { id: pluginId },
        data: { status: 'needs_auth' },
      });
      return true;
    });
  }

  private revokeSealed(
    pluginId: string,
    source: AppSource,
    secret: string | undefined,
  ): void {
    const login = secret && this.box.open<AppLogin>(pluginId, secret);
    if (login) this.revoke(pluginId, source, login);
  }

  /** In the background, when the app has a way to do it. */
  private revoke(pluginId: string, source: AppSource, login: AppLogin): void {
    const { client, tokens } = login;
    const send = this.fetchFor(
      originsOf(source, login),
      AbortSignal.timeout(REVOKE_MS),
    );
    const name = logNameOf(source, pluginId);
    const { revocationEndpoint } = login;
    if (!source.authOrigins && !revocationEndpoint) {
      this.logger.warn(`Revoking the login of ${name} failed: NO_ENDPOINT`);
      return;
    }
    const run = async () => {
      const endpoint =
        revocationEndpoint ??
        (await findRevocationEndpoint(
          send,
          client.authorization_server ?? source.url,
        ));
      if (!endpoint) return;
      const post = async (hint: 'refresh_token' | 'access_token') => {
        const token = tokens[hint];
        if (!token) return;
        const body = new URLSearchParams({
          token,
          token_type_hint: hint,
          client_id: client.client_id,
        });
        if (client.client_secret) {
          body.set('client_secret', client.client_secret);
        }
        const response = await send(endpoint, { method: 'POST', body });
        await response.body?.cancel();
        if (!response.ok) throw new Error('refused');
      };
      await Promise.all([post('refresh_token'), post('access_token')]);
    };
    run().catch(() => {
      this.logger.warn(`Revoking the login of ${name} failed`);
    });
  }

  /** The only way a request about a login leaves, `knock` aside, which says nothing. */
  private fetchFor(allowed: AllowedOrigins, signal: AbortSignal): typeof fetch {
    return async (input, init) => {
      assertOrigin(input instanceof Request ? input.url : input, allowed);
      return this.outbound(input, { ...init, signal });
    };
  }

  /** Logs ids and codes only (NFR-SEC-02). */
  private logFailure(
    what: string,
    source: AppSource,
    id: string | undefined,
    code: string,
  ): void {
    this.logger.warn(`${what} of ${logNameOf(source, id)} failed: ${code}`);
  }
}

/**
 * Taken first by everything that changes a login, so a new one and the end of the
 * old one do not mix. False when the app is gone.
 */
async function lockApp(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<
    unknown[]
  >`SELECT id FROM "UserPlugin" WHERE id = ${id}::uuid FOR UPDATE`;
  return rows.length > 0;
}

/**
 * Deletes the stored login and gives its secret. One statement: a refresh that is
 * storing a new token is waited for, and that token is the one returned.
 */
async function takeSecret(
  tx: Prisma.TransactionClient,
  pluginId: string,
): Promise<string | undefined> {
  const rows = await tx.$queryRaw<{ secret: string }[]>`
    DELETE FROM "PluginCredential" WHERE "pluginId" = ${pluginId}::uuid
    RETURNING secret`;
  return rows[0]?.secret;
}

function isUsable(login: AppLogin, rejected: string | undefined): boolean {
  if (login.tokens.access_token === rejected) return false;
  if (login.expiresAt === null) return true;
  // One that cannot be refreshed is used to its end.
  const margin = login.tokens.refresh_token ? REFRESH_BEFORE_MS : 0;
  return Date.now() < login.expiresAt - margin;
}

function isRefresh(body: unknown): boolean {
  return (
    body instanceof URLSearchParams &&
    body.get('grant_type') === 'refresh_token'
  );
}

/** An OAuth error with a 4xx. Without that body it may be a proxy in between. */
async function isRefusal(response: Response): Promise<boolean> {
  const { status } = response;
  if (status < 400 || status >= 500 || status === 429) return false;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as { error?: unknown }).error === 'string'
  );
}

/** From the metadata of the auth server (RFC 8414), which the library keeps to itself. */
async function findRevocationEndpoint(
  send: typeof fetch,
  authServer: string,
): Promise<string | undefined> {
  const { origin, pathname } = new URL(authServer);
  const base = `${origin}/.well-known/oauth-authorization-server`;
  for (const url of new Set([base + pathname.replace(/\/$/, ''), base])) {
    const response = await send(url);
    if (!response.ok) {
      await response.body?.cancel();
      continue;
    }
    const metadata = (await response.json()) as {
      revocation_endpoint?: unknown;
    } | null;
    const endpoint = metadata?.revocation_endpoint;
    return typeof endpoint === 'string' ? endpoint : undefined;
  }
  return undefined;
}
