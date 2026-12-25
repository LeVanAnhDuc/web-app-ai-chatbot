import { Logger } from '@nestjs/common';
import {
  oauthError,
  startFakeAuthServer,
} from '../../../test/utils/fake-auth-server.js';
import type { FakeAuthServer } from '../../../test/utils/fake-auth-server.js';
import { startFakeMcp } from '../../../test/utils/fake-mcp.js';
import type { Env } from '../../config/env.js';
import type { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { McpClientService } from './mcp-client.service.js';
import { customSource, packageSource } from './app-source.js';
import type { AppSource } from './app-source.js';
import type { PluginPackage } from './package-loader.js';
import type { PackagesService } from './packages.service.js';
import { PluginAuthService } from './plugin-auth.service.js';
import { SecretBox } from './secret-box.js';

const ID = 'row';
const env = { NODE_ENV: 'test', CLIENT_ORIGIN: 'http://localhost:3400' } as Env;

let auth: FakeAuthServer;
let mcp: Awaited<ReturnType<typeof startFakeMcp>>;
let inMarketplace: PluginPackage;
let pkg: AppSource;

/** One installed app in memory, in place of the database. */
function setup() {
  const store = {
    status: 'needs_auth',
    secret: null as string | null,
    flow: null as string | null,
  };
  type Where = { where: { secret?: string } };
  const holds = ({ where }: Where) =>
    store.secret !== null &&
    (where.secret === undefined || where.secret === store.secret);
  const db = {
    $transaction: (run: (tx: unknown) => unknown) => run(db),
    $queryRaw: async (sql: TemplateStringsArray) => {
      const text = sql.join('');
      if (text.includes('DELETE FROM "PluginAuthFlow"')) {
        return [{ pluginId: ID, secret: store.flow, catalogId: pkg.catalogId }];
      }
      if (text.includes('DELETE FROM "PluginCredential"')) {
        const { secret } = store;
        store.secret = null;
        return secret === null ? [] : [{ secret }];
      }
      return [{ id: ID }];
    },
    userPlugin: {
      updateMany: async ({ data }: { data: { status: string } }) => {
        store.status = data.status;
        return { count: 1 };
      },
    },
    pluginAuthFlow: {
      deleteMany: async () => ({ count: 0 }),
      create: async ({ data }: { data: { secret: string } }) => {
        store.flow = data.secret;
      },
    },
    pluginCredential: {
      findUnique: async () => store.secret && { secret: store.secret },
      updateMany: async (query: Where & { data: { secret: string } }) => {
        if (!holds(query)) return { count: 0 };
        store.secret = query.data.secret;
        return { count: 1 };
      },
      deleteMany: async (query: Where) => {
        if (!holds(query)) return { count: 0 };
        store.secret = null;
        return { count: 1 };
      },
      create: async ({ data }: { data: { secret: string } }) => {
        store.secret = data.secret;
      },
    },
  };
  const service = new PluginAuthService(
    env,
    db as unknown as PrismaService,
    { find: () => inMarketplace } as unknown as PackagesService,
    new McpClientService(env),
    new SecretBox(Buffer.alloc(32, 1)),
  );
  const login = async () => {
    const { authorizationUrl } = await service.begin(pkg, { id: ID });
    const params = await auth.visit(authorizationUrl);
    expect(await service.finish('user', params)).toEqual({
      pluginId: ID,
      result: 'connected',
    });
  };
  return { service, store, db, login };
}

beforeEach(async () => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  auth = await startFakeAuthServer();
  mcp = await startFakeMcp([
    { name: 'search', description: '', inputSchema: {}, run: () => 'ok' },
  ]);
  mcp.protect({
    authServer: auth.url,
    accepts: (token) => auth.accepts(token),
  });
  inMarketplace = {
    id: 'notes',
    name: 'Notes',
    description: '',
    about: '',
    url: mcp.url,
    auth: 'oauth',
    authOrigins: [auth.url],
    skills: [],
    tools: [{ name: 'search', label: 'Tìm', access: 'read' }],
  };
  pkg = packageSource(inMarketplace);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await auth.close();
  await mcp.close();
});

describe('PluginAuthService.accessToken', () => {
  it('refreshes from 60 seconds before the end', async () => {
    const t = setup();
    auth.expiresIn = 90;
    await t.login();
    const first = await t.service.accessToken(ID, pkg);
    expect(auth.calls.refresh).toBe(0);
    auth.expiresIn = 59;
    const second = await t.service.accessToken(ID, pkg, first);
    expect(second).not.toBe(first);
    expect(await t.service.accessToken(ID, pkg)).not.toBe(second);
    expect(auth.calls.refresh).toBe(2);
  });

  it('refreshes once for callers that were refused the same token', async () => {
    const t = setup();
    await t.login();
    const old = await t.service.accessToken(ID, pkg);
    const [a, b] = await Promise.all([
      t.service.accessToken(ID, pkg, old),
      t.service.accessToken(ID, pkg, old),
    ]);
    expect(a).toBe(b);
    // One that comes late with the old token gets the stored new one.
    expect(await t.service.accessToken(ID, pkg, old)).toBe(a);
    expect(auth.calls.refresh).toBe(1);
  });

  it.each([
    ['invalid_grant', oauthError('invalid_grant')],
    ['invalid_client', oauthError('invalid_client', 401)],
    ['unauthorized_client', oauthError('unauthorized_client')],
    ['a code the library does not know', oauthError('invalid_request')],
  ])('loses the login when the refresh gets %s', async (_what, answer) => {
    const t = setup();
    await t.login();
    const old = await t.service.accessToken(ID, pkg);
    auth.refresh = answer;
    await expect(t.service.accessToken(ID, pkg, old)).rejects.toMatchObject({
      name: 'PluginCallError',
      code: 'NEEDS_AUTH',
      sent: false,
    });
    expect(t.store).toMatchObject({ status: 'needs_auth', secret: null });
    expect(auth.calls).toMatchObject({ register: 1, refresh: 1 });
  });

  it.each([
    ['503', { status: 503, body: 'down' }],
    ['503 that says invalid_grant', oauthError('invalid_grant', 503)],
    ['429', oauthError('invalid_client', 429)],
    ['a page of a proxy', { status: 403, body: '<html></html>' }],
    ['a dropped connection', 'drop' as const],
    ['an unreadable answer', { status: 200, body: '{}' }],
  ])('keeps the login when the refresh gets %s', async (_what, answer) => {
    const t = setup();
    await t.login();
    const { secret } = t.store;
    const old = await t.service.accessToken(ID, pkg);
    auth.refresh = answer;
    await expect(t.service.accessToken(ID, pkg, old)).rejects.toMatchObject({
      name: 'PluginCallError',
      code: 'UNREACHABLE',
    });
    expect(t.store).toMatchObject({ status: 'ready', secret });
    expect(auth.calls.register).toBe(1);
  });

  it.each([
    ['the auth server', () => auth.close()],
    ['the app', () => mcp.close()],
    [
      'the metadata',
      () => void (auth.metadata = { token_endpoint: `${auth.url}/other` }),
    ],
  ])('keeps the login when %s is away or odd', async (_what, breakIt) => {
    const t = setup();
    await t.login();
    const old = await t.service.accessToken(ID, pkg);
    await breakIt();
    await expect(t.service.accessToken(ID, pkg, old)).rejects.toMatchObject({
      code: 'UNREACHABLE',
    });
    expect(t.store.status).toBe('ready');
    expect(t.store.secret).not.toBeNull();
  });

  it('leaves alone a login that replaced the one it was refreshing', async () => {
    const t = setup();
    await t.login();
    const old = await t.service.accessToken(ID, pkg);
    let release!: () => void;
    auth.held = new Promise((resolve) => (release = resolve));
    const running = t.service.accessToken(ID, pkg, old);
    await vi.waitFor(() => expect(auth.calls.refresh).toBe(1));
    // Holds only the refresh, not the login that overtakes it.
    auth.held = null;
    await t.login();
    const { secret } = t.store;
    release();
    const token = await running;
    expect(t.store).toMatchObject({ status: 'ready', secret });
    expect(token).not.toBe(old);
    expect(await t.service.accessToken(ID, pkg)).toBe(token);
  });

  it('gives NEEDS_AUTH and says so when there is no login', async () => {
    const t = setup();
    t.store.status = 'ready';
    await expect(t.service.accessToken(ID, pkg)).rejects.toMatchObject({
      code: 'NEEDS_AUTH',
    });
    expect(t.store.status).toBe('needs_auth');
  });
});

describe('PluginAuthService.target', () => {
  it('has only a custom app say that it may need a login', () => {
    const { service } = setup();
    const url = 'https://app.example/mcp';
    const custom = customSource({ id: ID, name: 'A', url });
    expect(service.target(ID, custom)).toEqual({ url, mayNeedLogin: true });
    expect(service.target(ID, { ...pkg, auth: 'none' })).toEqual({
      url: pkg.url,
    });
  });
});

describe('PluginAuthService.disconnect', () => {
  it('cancels a login that is finished while it runs', async () => {
    const t = setup();
    const { authorizationUrl } = await t.service.begin(pkg, { id: ID });
    const params = await auth.visit(authorizationUrl);
    let finishing!: Promise<unknown>;
    // It takes its flow just before that is deleted.
    vi.spyOn(t.db.pluginAuthFlow, 'deleteMany').mockImplementationOnce(
      async () => {
        finishing = t.service.finish('user', params);
        return { count: 0 };
      },
    );
    await t.service.disconnect(ID, pkg);
    expect(await finishing).toEqual({ pluginId: ID, result: 'failed' });
    expect(t.store).toMatchObject({ status: 'needs_auth', secret: null });
  });
});

describe('PluginAuthService.refused', () => {
  it('ends the login the app refused, and revokes it', async () => {
    const t = setup();
    await t.login();
    const token = await t.service.accessToken(ID, pkg);
    await t.service.refused(ID, pkg, token);
    expect(t.store).toMatchObject({ status: 'needs_auth', secret: null });
    await vi.waitFor(() =>
      expect(auth.revocations.map((form) => form.token)).toContain(token),
    );
  });

  it('leaves a login that took its place', async () => {
    const t = setup();
    await t.login();
    const old = await t.service.accessToken(ID, pkg);
    await t.login();
    const { secret } = t.store;
    await t.service.refused(ID, pkg, old);
    expect(t.store).toMatchObject({ status: 'ready', secret });
  });

  it('waits for a refresh that is replacing the token', async () => {
    const t = setup();
    await t.login();
    const old = await t.service.accessToken(ID, pkg);
    let release!: () => void;
    auth.held = new Promise((resolve) => (release = resolve));
    const refresh = t.service.accessToken(ID, pkg, old);
    await vi.waitFor(() => expect(auth.calls.refresh).toBe(1));
    const refused = t.service.refused(ID, pkg, old);
    release();
    await refused;
    expect(t.store.status).toBe('ready');
    expect(await t.service.accessToken(ID, pkg)).toBe(await refresh);
  });
});
