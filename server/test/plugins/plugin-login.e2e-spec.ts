import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import request from 'supertest';
import { Logger } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { getStorageToken } from '@nestjs/throttler';
import type { ThrottlerStorageService } from '@nestjs/throttler';
import type { InstallResult } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { packageSource } from '../../src/modules/plugins/app-source.js';
import type { PluginPackage } from '../../src/modules/plugins/package-loader.js';
import { PackagesService } from '../../src/modules/plugins/packages.service.js';
import { PluginAuthService } from '../../src/modules/plugins/plugin-auth.service.js';
import type { AppLogin } from '../../src/modules/plugins/oauth-provider.js';
import { SecretBox } from '../../src/modules/plugins/secret-box.js';
import { PluginToolsService } from '../../src/modules/plugins/plugin-tools.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { startFakeMcp } from '../utils/fake-mcp.js';
import type { FakeTool } from '../utils/fake-mcp.js';
import { oauthError, startFakeAuthServer } from '../utils/fake-auth-server.js';
import type {
  CallbackParams,
  FakeAuthServer,
} from '../utils/fake-auth-server.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const fakeTool = (name: string): FakeTool => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object', properties: {} },
  run: () => 'found',
});

describe.skipIf(!hasDb)('logging in to an app (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mcp: Awaited<ReturnType<typeof startFakeMcp>>;
  let auth: FakeAuthServer;
  let cookieA: string;
  let cookieB: string;
  let userA: string;
  /** Everything a client or a log was given, without the login url. */
  let shown: string[];

  const pkg = (extra: Partial<PluginPackage> = {}): PluginPackage => ({
    id: 'notes',
    name: 'Notes',
    description: 'in short',
    about: 'at length',
    url: mcp.url,
    auth: 'oauth',
    authOrigins: [auth.url],
    skills: [],
    tools: [
      { name: 'search', label: 'Tìm', access: 'read' },
      { name: 'open', label: 'Mở', access: 'read' },
    ],
    ...extra,
  });
  const usePackages = (...packages: PluginPackage[]) =>
    app.get(PackagesService).overrideForTests(packages);

  const send = async (
    method: 'get' | 'post' | 'delete',
    path: string,
    { body, cookie = cookieA }: { body?: object; cookie?: string } = {},
  ) => {
    const res = await request(app.getHttpServer())
      [method](`/api/plugins${path}`)
      .set('Cookie', cookie)
      .send(body);
    const { authorizationUrl: _, ...rest } = res.body as InstallResult;
    shown.push(JSON.stringify(rest));
    return res;
  };
  const install = async (status = 201) => {
    const res = await send('post', '', { body: { catalogId: 'notes' } });
    expect(res.status).toBe(status);
    return res.body as Required<InstallResult>;
  };
  const callback = (params: object, cookie = cookieA) =>
    send('post', '/oauth/callback', { body: params, cookie });
  const connected = async () => {
    const { plugin, authorizationUrl } = await install();
    const res = await callback(await auth.visit(authorizationUrl));
    expect(res.body).toEqual({ pluginId: plugin.id, result: 'connected' });
    return plugin.id;
  };
  const detail = async (id: string) =>
    (await send('get', `/${id}`)).body.plugin;
  const row = (id: string) =>
    prisma.userPlugin.findUniqueOrThrow({
      where: { id },
      include: { credential: true },
    });
  /** What the chat does: the tools of a turn, one of them run. */
  const runTool = async (name = 'notes__search') => {
    const turn = await app.get(PluginToolsService).forTurn(userA, randomUUID());
    return turn!.tools[name]!.execute!(
      {},
      { toolCallId: 'c1', messages: [], context: {} },
    ) as Promise<string>;
  };
  /** A login the fake server never gave, as it would be stored. */
  const sealed = (id: string, name: string) => {
    const login: AppLogin = {
      client: { client_id: 'client-1', authorization_server: auth.url },
      tokens: { access_token: name, token_type: 'bearer' },
      expiresAt: null,
    };
    return app.get(SecretBox).seal(id, login);
  };
  /** Until another transaction waits for a lock that is held here. */
  const someoneWaits = () =>
    vi.waitFor(async () => {
      const waiting = await prisma.$queryRaw<unknown[]>`
        SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      expect(waiting.length).toBeGreaterThan(0);
    });
  const revoked = () => auth.revocations.map((form) => form.token);
  const token = (id: string, rejected?: string) =>
    app.get(PluginAuthService).accessToken(id, packageSource(pkg()), rejected);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'login-a@example.com');
    cookieB = await registerUser(app, 'login-b@example.com');
    userA = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'login-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    await prisma.userPlugin.deleteMany();
    mcp = await startFakeMcp([fakeTool('search'), fakeTool('open')]);
    auth = await startFakeAuthServer();
    mcp.protect({
      authServer: auth.url,
      accepts: (token) => auth.accepts(token),
    });
    usePackages(pkg());
    shown = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args) => {
        shown.push(JSON.stringify(args));
      });
    }
    // Its shutdown hook is the only thing that empties all the counters.
    app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await mcp.close();
    await auth.close();
    const everything = shown.join('\n');
    for (const secret of auth.secrets) {
      expect(everything.includes(secret), 'a secret was shown').toBe(false);
    }
  });
  afterAll(async () => {
    await app.close();
  });

  describe('connecting', () => {
    it('installs, logs in and runs a tool', async () => {
      const { plugin, authorizationUrl } = await install();
      expect(plugin).toMatchObject({
        status: 'needs_auth',
        auth: 'oauth',
        connectedAt: null,
      });
      expect((await row(plugin.id)).tools).toEqual([]);
      // Nothing was read yet: the page lists what the package promises.
      expect((await detail(plugin.id)).tools).toEqual(
        pkg().tools.map((tool) => ({ ...tool, rule: null })),
      );
      const redirect = `${process.env.CLIENT_ORIGIN}/plugins/callback`;
      expect(auth.registrations).toEqual([
        expect.objectContaining({
          client_name: 'AI Chatbot',
          redirect_uris: [redirect],
          token_endpoint_auth_method: 'none',
        }),
      ]);
      const url = new URL(authorizationUrl);
      expect(url.origin).toBe(auth.url);
      expect(url.searchParams.get('resource')).toBe(mcp.url);

      const params = await auth.visit(authorizationUrl);
      const res = await callback(params);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ pluginId: plugin.id, result: 'connected' });
      const page = await detail(plugin.id);
      expect(page).toMatchObject({
        status: 'ready',
        connectedAt: expect.any(String),
      });
      expect(page.tools).toHaveLength(2);
      expect(await runTool()).toBe('found');
      expect(mcp.calls).toEqual([{ name: 'search', args: {} }]);
      expect(await install(200)).toEqual({ plugin: expect.anything() });
    });

    it('stores neither the state nor a token in the clear', async () => {
      const { authorizationUrl } = await install();
      const state = new URL(authorizationUrl).searchParams.get('state')!;
      const [flow] = await prisma.pluginAuthFlow.findMany();
      expect(flow!.stateHash).toBe(
        createHash('sha256').update(state).digest('hex'),
      );
      const left = flow!.expiresAt.getTime() - Date.now();
      expect(left).toBeGreaterThan(9 * 60_000);
      expect(left).toBeLessThanOrEqual(10 * 60_000);
      await callback(await auth.visit(authorizationUrl));
      const stored = JSON.stringify([
        flow,
        await prisma.pluginCredential.findMany(),
      ]);
      for (const secret of auth.secrets) expect(stored).not.toContain(secret);
    });

    it('gives a new url with 200 while the login is not finished', async () => {
      const first = await install();
      const second = await install(200);
      expect(second.plugin.id).toBe(first.plugin.id);
      expect(second.authorizationUrl).not.toBe(first.authorizationUrl);
      const res = await callback(await auth.visit(second.authorizationUrl));
      expect(res.body.result).toBe('connected');
    });

    it('leaves one app after two parallel installs', async () => {
      const both = await Promise.all(
        [1, 2].map(() => send('post', '', { body: { catalogId: 'notes' } })),
      );
      for (const res of both) expect([200, 201]).toContain(res.status);
      expect(both[0]!.body.plugin.id).toBe(both[1]!.body.plugin.id);
      expect(await prisma.userPlugin.count()).toBe(1);
    });

    it('409 for the 21st app', async () => {
      await prisma.userPlugin.createMany({
        data: Array.from({ length: 20 }, (_, i) => ({
          userId: userA,
          catalogId: `seed-${i}`,
          name: `Seed ${i}`,
          tools: [],
          toolsAt: new Date(),
        })),
      });
      const res = await send('post', '', { body: { catalogId: 'notes' } });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ code: 'LIMIT_REACHED' });
    });
  });

  describe('the callback', () => {
    it('takes a state once, also when it comes twice at once', async () => {
      const { authorizationUrl } = await install();
      const params = await auth.visit(authorizationUrl);
      const both = await Promise.all([callback(params), callback(params)]);
      expect(both.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([
        200, 400,
      ]);
      const again = await callback(params);
      expect(again.status).toBe(400);
      expect(again.body).toEqual({ code: 'PLUGIN_AUTH_EXPIRED' });
      expect(auth.calls.exchange).toBe(1);
    });

    it('400 for a state that is 11 minutes old, or unknown', async () => {
      const { plugin, authorizationUrl } = await install();
      const params = await auth.visit(authorizationUrl);
      // Started 11 minutes ago: the 10 minutes ended one minute ago.
      await prisma.pluginAuthFlow.updateMany({
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      for (const input of [params, { ...params, state: 'nope' }]) {
        const res = await callback(input);
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 'PLUGIN_AUTH_EXPIRED' });
      }
      expect(auth.calls.exchange).toBe(0);
      expect((await row(plugin.id)).status).toBe('needs_auth');
    });

    it('400 without a state, or with a code that is not text', async () => {
      const res = await callback({ code: 'x' });
      expect(res.status).toBe(400);
      expect(res.body.fields).toEqual({ state: 'REQUIRED' });
      const odd = await callback({ state: 'x', code: { a: 1 } });
      expect(odd.body.fields).toEqual({ code: 'REQUIRED' });
    });

    it('refuses the state of another account, who can still finish', async () => {
      const { authorizationUrl } = await install();
      const params = await auth.visit(authorizationUrl);
      const res = await callback(params, cookieB);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ code: 'PLUGIN_AUTH_EXPIRED' });
      expect((await callback(params)).body.result).toBe('connected');
      expect((await send('get', '', { cookie: cookieB })).body.plugins).toEqual(
        [],
      );
    });

    it('says denied when the user cancels', async () => {
      const { plugin, authorizationUrl } = await install();
      const params = await auth.visit(authorizationUrl, 'deny');
      expect((await callback(params)).body).toEqual({
        pluginId: plugin.id,
        result: 'denied',
      });
      expect((await callback(params)).status).toBe(400);
      expect((await row(plugin.id)).status).toBe('needs_auth');
    });

    it.each<[string, (params: CallbackParams) => object | void]>([
      ['another error', ({ state }) => ({ state, error: 'server_error' })],
      ['no code', ({ state }) => ({ state })],
      ['a wrong code', (params) => ({ ...params, code: 'wrong' })],
      ['a wrong issuer', (p) => ({ ...p, iss: 'https://evil.example' })],
      [
        'a refused code',
        () => void (auth.exchange = oauthError('invalid_grant')),
      ],
      ['an app without the tools', () => mcp.setTools([fakeTool('wipe')])],
      [
        'an app that refuses the token',
        () => mcp.protect({ authServer: auth.url, accepts: () => false }),
      ],
    ])('says failed for %s, and keeps no login', async (_what, change) => {
      const { plugin, authorizationUrl } = await install();
      const params = await auth.visit(authorizationUrl);
      const res = await callback(change(params) ?? params);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ pluginId: plugin.id, result: 'failed' });
      expect(await row(plugin.id)).toMatchObject({
        status: 'needs_auth',
        credential: null,
      });
    });
  });

  describe('a login elsewhere', () => {
    it.each([
      ['the metadata of the app', () => ({ authOrigins: [mcp.url] })],
      [
        'the token endpoint',
        () => {
          auth.metadata = { token_endpoint: 'https://evil.example/token' };
        },
      ],
      [
        'the login page',
        () => {
          auth.metadata = {
            authorization_endpoint: 'https://evil.example/authorize',
          };
        },
      ],
      [
        'a login page that is no web page',
        () => {
          auth.metadata = { authorization_endpoint: `blob:${auth.url}/x` };
        },
      ],
      [
        'the registration',
        () => {
          auth.metadata = {
            registration_endpoint: 'https://evil.example/register',
          };
        },
      ],
    ])('502 and nothing stored for %s', async (_what, change) => {
      usePackages(pkg(change() ?? {}));
      const res = await send('post', '', { body: { catalogId: 'notes' } });
      expect(res.status).toBe(502);
      expect(res.body).toEqual({ code: 'PLUGIN_UNREACHABLE' });
      expect(await prisma.userPlugin.count()).toBe(0);
      expect(await prisma.pluginAuthFlow.count()).toBe(0);
    });

    it('502 and nothing stored when the auth server is down', async () => {
      await auth.close();
      await install(502);
      expect(await prisma.userPlugin.count()).toBe(0);
    });
  });

  describe('staying logged in', () => {
    it('refreshes an expired token once for 5 calls at once', async () => {
      auth.expiresIn = 30;
      const id = await connected();
      auth.expiresIn = 3600;
      const { connectedAt } = (await row(id)).credential!;
      const results = await Promise.all([1, 2, 3, 4, 5].map(() => runTool()));
      expect(results).toEqual(Array(5).fill('found'));
      expect(auth.calls.refresh).toBe(1);
      // The new one is stored, and used as long as it is good.
      await runTool();
      expect(auth.calls.refresh).toBe(1);
      expect((await row(id)).credential!.connectedAt).toEqual(connectedAt);
    });

    it('stores no origins, those of the package count', async () => {
      const id = await connected();
      await token(id, await token(id));
      expect(auth.calls.refresh).toBe(1);
      const { secret } = (await row(id)).credential!;
      const login = app.get(SecretBox).open<AppLogin>(id, secret);
      expect(login).toHaveProperty('tokens');
      expect(login).not.toHaveProperty('origins');
    });

    it('gets a new token once when the app refuses the old one', async () => {
      await connected();
      auth.dropAccessTokens();
      expect(await runTool()).toBe('found');
      expect(auth.calls.refresh).toBe(1);
      expect(mcp.calls).toHaveLength(1);
    });

    it('needs a login again when the refresh is refused', async () => {
      const id = await connected();
      auth.dropAccessTokens();
      auth.refresh = oauthError('invalid_grant');
      await expect(runTool()).rejects.toThrow();
      expect(await row(id)).toMatchObject({
        status: 'needs_auth',
        credential: null,
      });
      expect((await row(id)).tools).toHaveLength(2);
      expect(auth.calls).toMatchObject({ register: 1, refresh: 1 });
      expect(mcp.calls).toEqual([]);
    });

    it('stays connected while the auth server is down', async () => {
      const id = await connected();
      auth.dropAccessTokens();
      auth.refresh = { status: 503, body: 'down' };
      await expect(token(id, await token(id))).rejects.toMatchObject({
        name: 'PluginCallError',
        code: 'UNREACHABLE',
      });
      expect(await row(id)).toMatchObject({
        status: 'ready',
        credential: expect.anything(),
      });
      expect(auth.calls.register).toBe(1);
      expect(await prisma.pluginAuthFlow.count()).toBe(0);
      auth.refresh = null;
      expect(await runTool()).toBe('found');
    });

    it('needs a login again after CREDENTIALS_KEY changed', async () => {
      const id = await connected();
      const other = await createTestApp({
        CREDENTIALS_KEY: Buffer.alloc(32, 2).toString('base64'),
      });
      try {
        await expect(
          other.get(PluginAuthService).accessToken(id, packageSource(pkg())),
        ).rejects.toMatchObject({ code: 'NEEDS_AUTH' });
      } finally {
        await other.close();
      }
      expect(await detail(id)).toMatchObject({
        status: 'needs_auth',
        connectedAt: null,
      });
    });

    it('reads the definitions with the token, and notices a lost login', async () => {
      const id = await connected();
      const old = new Date(Date.now() - 11 * 60_000);
      const age = () =>
        prisma.userPlugin.update({ where: { id }, data: { toolsAt: old } });
      await age();
      mcp.setTools([fakeTool('open')]);
      await detail(id);
      await vi.waitFor(async () =>
        expect((await row(id)).tools).toHaveLength(1),
      );

      await age();
      mcp.protect({ authServer: auth.url, accepts: () => false });
      expect((await detail(id)).status).toBe('ready');
      await vi.waitFor(async () =>
        expect(await detail(id)).toMatchObject({
          status: 'needs_auth',
          connectedAt: null,
        }),
      );
      // Nobody asks an app without a login.
      mcp.methods.length = 0;
      await detail(id);
      expect(mcp.methods).toEqual([]);
    });
  });

  describe('an app that refuses its login only when a tool is called', () => {
    const refuseCalls = () =>
      mcp.protect({
        authServer: auth.url,
        accepts: (token, method) =>
          method !== 'tools/call' && auth.accepts(token),
      });

    it('asks for a login, once, and in the next turn at once', async () => {
      const id = await connected();
      refuseCalls();
      mcp.methods.length = 0;
      await expect(runTool()).rejects.toMatchObject({ outcome: 'needs_auth' });
      expect(mcp.methods.filter((m) => m === 'tools/call')).toHaveLength(1);
      expect(await row(id)).toMatchObject({
        status: 'needs_auth',
        credential: null,
      });
      mcp.methods.length = 0;
      await expect(runTool('notes__connect')).rejects.toMatchObject({
        outcome: 'needs_auth',
      });
      expect(mcp.methods).toEqual([]);
    });

    it('leaves a login that replaced it meanwhile', async () => {
      const id = await connected();
      const secret = sealed(id, 'newer');
      const target = app
        .get(PluginAuthService)
        .target(id, packageSource(pkg()));
      const old = await target.token!();
      await prisma.pluginCredential.update({
        where: { pluginId: id },
        data: { secret },
      });
      await app.get(PluginAuthService).refused(id, packageSource(pkg()), old);
      expect(await row(id)).toMatchObject({
        status: 'ready',
        credential: { secret },
      });
    });
  });

  describe('disconnecting', () => {
    const disconnect = (id: string, cookie = cookieA) =>
      send('delete', `/${id}/connection`, { cookie });

    it('revokes, and keeps tools, rules and switches', async () => {
      const id = await connected();
      const access = await token(id);
      await prisma.userPlugin.update({
        where: { id },
        data: { enabled: false },
      });
      await prisma.pluginToolRule.create({
        data: {
          pluginId: id,
          toolName: 'open',
          rule: 'block',
          fingerprint: 'f',
        },
      });

      expect((await disconnect(id)).status).toBe(204);

      expect(await row(id)).toMatchObject({
        status: 'needs_auth',
        enabled: false,
        credential: null,
      });
      expect((await row(id)).tools).toHaveLength(2);
      expect(await prisma.pluginToolRule.count()).toBe(1);
      await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
      expect(auth.accepts(access)).toBe(false);
      expect(auth.revocations.map((r) => r.token_type_hint).toSorted()).toEqual(
        ['access_token', 'refresh_token'],
      );
      expect(auth.revocations[0]!.client_id).toBe('client-1');
      // Doing it again is no error.
      expect((await disconnect(id)).status).toBe(204);
    });

    it('shows the secret of a confidential client, to the app only', async () => {
      auth.confidential = true;
      const id = await connected();
      await token(id, await token(id));
      expect(auth.calls.refresh).toBe(1);
      const access = await token(id);
      expect((await disconnect(id)).status).toBe(204);
      await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
      expect(auth.revocations[0]!.client_secret).toEqual(expect.any(String));
      expect(auth.accepts(access)).toBe(false);
    });

    it('revokes the token of a refresh that ends at the same moment', async () => {
      const id = await connected();
      let running!: Promise<unknown>;
      await prisma.$transaction(async (tx) => {
        await tx.pluginCredential.update({
          where: { pluginId: id },
          data: { secret: sealed(id, 'refreshed') },
        });
        running = disconnect(id);
        await someoneWaits();
      });
      await running;
      await vi.waitFor(() => expect(revoked()).toEqual(['refreshed']));
      expect((await row(id)).credential).toBeNull();
    });

    it('cancels a login that was started', async () => {
      const id = await connected();
      const { body } = await send('post', `/${id}/connect`);
      const params = await auth.visit(body.authorizationUrl);
      await disconnect(id);
      expect(await prisma.pluginAuthFlow.count()).toBe(0);
      expect((await callback(params)).body).toEqual({
        code: 'PLUGIN_AUTH_EXPIRED',
      });
      expect(auth.calls.exchange).toBe(1);
    });

    it('cancels a login whose code is being exchanged', async () => {
      const { plugin, authorizationUrl } = await install();
      const params = await auth.visit(authorizationUrl);
      let release!: () => void;
      auth.held = new Promise((resolve) => (release = resolve));
      const running = callback(params);
      await vi.waitFor(() => expect(auth.calls.exchange).toBe(1));
      await disconnect(plugin.id);
      release();
      expect((await running).body).toEqual({
        pluginId: plugin.id,
        result: 'failed',
      });
      expect(await row(plugin.id)).toMatchObject({
        status: 'needs_auth',
        credential: null,
      });
      await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
      // A login started after that is a new decision.
      auth.held = null;
      const again = await install(200);
      const res = await callback(await auth.visit(again.authorizationUrl));
      expect(res.body.result).toBe('connected');
    });

    it('does not wait for an app that hangs', async () => {
      const id = await connected();
      auth.revokeHangs = true;
      const start = Date.now();
      expect((await disconnect(id)).status).toBe(204);
      expect(Date.now() - start).toBeLessThan(2_000);
      expect((await row(id)).credential).toBeNull();
    });

    it('never sends a token to a revocation endpoint elsewhere', async () => {
      const id = await connected();
      const other = await startFakeAuthServer();
      auth.metadata = { revocation_endpoint: `${other.url}/revoke` };
      await disconnect(id);
      await vi.waitFor(() =>
        expect(shown.join()).toContain('Revoking the login of notes failed'),
      );
      expect(other.calls.revoke).toBe(0);
      await other.close();
    });

    it('does not bring back a login that was refreshing', async () => {
      const id = await connected();
      const old = await token(id);
      let release!: () => void;
      auth.held = new Promise((resolve) => (release = resolve));
      const outcome = expect(token(id, old)).rejects.toMatchObject({
        code: 'NEEDS_AUTH',
      });
      await vi.waitFor(() => expect(auth.calls.refresh).toBe(1));
      await disconnect(id);
      release();
      await outcome;
      expect(await row(id)).toMatchObject({
        status: 'needs_auth',
        credential: null,
      });
      // Both the old pair and the one that came too late.
      await vi.waitFor(() => expect(auth.revocations).toHaveLength(4));
    });

    it('400 for an app without a login, 404 for that of someone else', async () => {
      const id = await connected();
      expect((await disconnect(id, cookieB)).status).toBe(404);
      expect((await disconnect('nope')).status).toBe(404);
      expect(
        (await send('post', `/${id}/connect`, { cookie: cookieB })).status,
      ).toBe(404);
      expect((await row(id)).status).toBe('ready');
      usePackages(pkg({ auth: 'none', authOrigins: [] }));
      const res = await disconnect(id);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect((await send('post', `/${id}/connect`)).status).toBe(400);
    });

    it('revokes when the app is removed', async () => {
      const id = await connected();
      expect((await send('delete', `/${id}`)).status).toBe(204);
      expect(await prisma.userPlugin.count()).toBe(0);
      await vi.waitFor(() => expect(auth.calls.revoke).toBe(2));
    });

    it('revokes a login that was finished while the app was removed', async () => {
      const { plugin } = await install();
      const pluginId = plugin.id;
      let running!: Promise<{ status: number }>;
      await prisma.$transaction(async (tx) => {
        await tx.userPlugin.update({
          where: { id: pluginId },
          data: { status: 'ready' },
        });
        await tx.pluginCredential.create({
          data: {
            pluginId,
            secret: sealed(pluginId, 'late'),
            connectedAt: new Date(),
          },
        });
        running = send('delete', `/${pluginId}`);
        await someoneWaits();
      });
      expect((await running).status).toBe(204);
      expect(await prisma.userPlugin.count()).toBe(0);
      await vi.waitFor(() => expect(revoked()).toEqual(['late']));
    });
  });

  describe('connecting again', () => {
    const connect = async (id: string) => {
      const res = await send('post', `/${id}/connect`);
      expect(res.status).toBe(200);
      return res.body.authorizationUrl as string;
    };

    it('keeps the old login until the new one is there', async () => {
      const id = await connected();
      const old = await token(id);
      const url = await connect(id);
      expect(await runTool()).toBe('found');
      expect(await token(id)).toBe(old);
      const res = await callback(await auth.visit(url));
      expect(res.body.result).toBe('connected');
      const now = await token(id);
      expect(now).not.toBe(old);
      // Only the login it replaced is revoked.
      await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
      expect(revoked()).toContain(old);
      expect(auth.accepts(now)).toBe(true);
    });

    it.each(['deny', 'fail'] as const)(
      'keeps the old login after one that ends in %s',
      async (how) => {
        const id = await connected();
        const before = await row(id);
        const params = await auth.visit(
          await connect(id),
          how === 'deny' ? 'deny' : 'allow',
        );
        if (how === 'fail') auth.exchange = oauthError('invalid_grant');
        await callback(params);
        expect(await row(id)).toEqual(before);
      },
    );
  });

  it('429 for the 11th request in a minute on each route', async () => {
    const id = randomUUID();
    const routes: [string, object, number][] = [
      ['', { catalogId: 'nope' }, 404],
      [`/${id}/connect`, {}, 404],
      ['/oauth/callback', { state: 'nope' }, 400],
    ];
    for (const [path, body, status] of routes) {
      for (let i = 0; i < 10; i++) {
        expect((await send('post', path, { body })).status).toBe(status);
      }
      expect((await send('post', path, { body })).status).toBe(429);
    }
  });

  it('401 without the cookie', async () => {
    const http = request(app.getHttpServer());
    const id = randomUUID();
    await http.post(`/api/plugins/${id}/connect`).expect(401);
    await http.delete(`/api/plugins/${id}/connection`).expect(401);
    await http.post('/api/plugins/oauth/callback').expect(401);
  });
});
