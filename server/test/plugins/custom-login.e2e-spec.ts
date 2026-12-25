import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { createServer } from 'node:http';
import type { RequestListener, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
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
import { customSource } from '../../src/modules/plugins/app-source.js';
import type { AppLogin } from '../../src/modules/plugins/oauth-provider.js';
import {
  McpClientService,
  PluginCallError,
} from '../../src/modules/plugins/mcp-client.service.js';
import { PluginAuthService } from '../../src/modules/plugins/plugin-auth.service.js';
import { PluginToolsService } from '../../src/modules/plugins/plugin-tools.service.js';
import { SecretBox } from '../../src/modules/plugins/secret-box.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { startFakeMcp } from '../utils/fake-mcp.js';
import type { FakeProtection, FakeTool } from '../utils/fake-mcp.js';
import { oauthError, startFakeAuthServer } from '../utils/fake-auth-server.js';
import type { FakeAuthServer } from '../utils/fake-auth-server.js';
import { publicHosts } from '../utils/public-hosts.js';

vi.mock('guarded-fetch', async (importActual) =>
  (await import('../utils/public-hosts.js')).withPublicHosts(
    await importActual(),
  ),
);

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const URL_A = 'https://app.example/mcp';
const LOGIN = 'https://login.example';
const OTHER = 'https://other.example';
const NAME = 'Sổ tay SECRET-NAME';
const ENDPOINTS = [
  'authorization_endpoint',
  'token_endpoint',
  'registration_endpoint',
  'revocation_endpoint',
];

const fakeTool = (name: string): FakeTool => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object', properties: {} },
  run: () => 'found',
});
const originOf = (server: Server) =>
  `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const listen = async (answer: RequestListener) => {
  const server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
};

describe.skipIf(!hasDb)(
  'logging in to an app added by its address (e2e)',
  () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let mcp: Awaited<ReturnType<typeof startFakeMcp>>;
    let auth: FakeAuthServer;
    let other: FakeAuthServer;
    /** Inside our network: nobody may ever connect. */
    let inside: Server;
    let connections: number;
    /** Sends every request on to another place. */
    let moving: Server;
    let cookie: string;
    let warn: { mock: { calls: unknown[][] } };

    const forgetRequests = () =>
      app
        .get<ThrottlerStorageService>(getStorageToken())
        .onApplicationShutdown();
    const send = (
      method: 'get' | 'post' | 'put' | 'delete',
      path: string,
      body?: object,
    ) => {
      forgetRequests();
      return request(app.getHttpServer())
        [method](`/api/plugins${path}`)
        .set('Cookie', cookie)
        .send(body);
    };
    const add = () => send('post', '', { name: NAME, url: URL_A });
    const started = async () =>
      (await add().expect(201)).body as Required<InstallResult>;
    const finished = async (authorizationUrl: string) =>
      (
        await send(
          'post',
          '/oauth/callback',
          await auth.visit(authorizationUrl),
        ).expect(200)
      ).body as unknown;
    const connected = async () => {
      const { plugin, authorizationUrl } = await started();
      expect(await finished(authorizationUrl)).toEqual({
        pluginId: plugin.id,
        result: 'connected',
      });
      return plugin.id;
    };
    const row = (id: string) =>
      prisma.userPlugin.findUniqueOrThrow({
        where: { id },
        include: { credential: true },
      });
    const login = async (id: string) =>
      app
        .get(SecretBox)
        .open<AppLogin>(id, (await row(id)).credential!.secret)!;
    const token = (id: string, rejected?: string) =>
      app
        .get(PluginAuthService)
        .accessToken(
          id,
          customSource({ id, name: NAME, url: URL_A, auth: 'oauth' }),
          rejected,
        );
    const protect = (over: Partial<FakeProtection> = {}) =>
      mcp.protect({
        authServer: LOGIN,
        url: URL_A,
        accepts: (given) => auth.accepts(given),
        ...over,
      });
    const openPage = async (id: string) => {
      await prisma.userPlugin.update({
        where: { id },
        data: { toolsAt: new Date(0) },
      });
      await send('get', `/${id}`).expect(200);
    };

    beforeAll(async () => {
      app = await createTestApp();
      prisma = app.get(PrismaService);
      await resetDb(prisma);
      cookie = await registerUser(app, 'custom-login@example.com');
      inside = await listen((_req, res) => res.end());
      inside.on('connection', () => {
        connections += 1;
      });
      moving = await listen((_req, res) => {
        res.writeHead(302, { location: `${originOf(inside)}/` }).end();
      });
    });
    beforeEach(async () => {
      await prisma.userPlugin.deleteMany();
      connections = 0;
      mcp = await startFakeMcp([fakeTool('look'), fakeTool('save')]);
      auth = await startFakeAuthServer(LOGIN);
      other = await startFakeAuthServer(OTHER);
      protect();
      const dead = await startFakeMcp();
      publicHosts.clear();
      for (const [host, url] of [
        ['app.example', mcp.url],
        ['login.example', auth],
        ['api.example', auth],
        ['other.example', other],
        ['moving.example', originOf(moving)],
        ['closed.example', dead.url],
      ] as const) {
        const local = typeof url === 'string' ? url : url.local;
        publicHosts.set(host, new URL(local).origin);
      }
      await dead.close();
      warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      // No test asks a real nameserver.
      for (const method of ['resolve4', 'resolve6'] as const) {
        vi.spyOn(dns.promises.Resolver.prototype, method).mockImplementation(
          (async (host: string) => {
            if (host === 'inside.example' && method === 'resolve4') {
              return ['10.0.0.5'];
            }
            throw Object.assign(new Error(host), { code: dns.NOTFOUND });
          }) as never,
        );
      }
    });
    afterEach(async () => {
      const logged = JSON.stringify(warn.mock.calls);
      vi.restoreAllMocks();
      await Promise.all([mcp.close(), auth.close(), other.close()]);
      expect(logged).not.toMatch(/SECRET|\.example|127\.0/);
      for (const secret of auth.secrets) {
        expect(logged.includes(secret), 'a secret was logged').toBe(false);
      }
    });
    afterAll(async () => {
      publicHosts.clear();
      for (const server of [inside, moving]) {
        server.closeAllConnections();
        server.close();
      }
      await app.close();
    });

    it('is added without its tools, and ready after the login', async () => {
      const { plugin, authorizationUrl } = await started();
      expect(plugin).toMatchObject({
        catalogId: null,
        name: NAME,
        host: 'app.example',
        auth: 'oauth',
        status: 'needs_auth',
        connectedAt: null,
      });
      expect(new URL(authorizationUrl).origin).toBe(LOGIN);
      expect((await row(plugin.id)).tools).toEqual([]);

      expect(await finished(authorizationUrl)).toEqual({
        pluginId: plugin.id,
        result: 'connected',
      });
      const page = await send('get', `/${plugin.id}`).expect(200);
      expect(page.body.plugin).toMatchObject({
        auth: 'oauth',
        status: 'ready',
        connectedAt: expect.any(String),
        tools: [
          { name: 'look', access: 'write', rule: 'ask' },
          { name: 'save', access: 'write', rule: 'ask' },
        ],
      });
      expect((await add().expect(200)).body).not.toHaveProperty(
        'authorizationUrl',
      );
    });

    it('gives a new login for the same address while none is finished', async () => {
      const first = await started();
      const again = (await add().expect(200)).body as Required<InstallResult>;
      expect(again.plugin.id).toBe(first.plugin.id);
      expect(await finished(again.authorizationUrl)).toMatchObject({
        result: 'connected',
      });
    });

    it('pins every origin the login uses, and stays within them', async () => {
      auth.metadata = {
        token_endpoint: 'https://api.example/token',
        revocation_endpoint: 'https://api.example/revoke',
      };
      const id = await connected();
      const pinned = ['https://app.example', LOGIN, 'https://api.example'];
      expect((await login(id)).origins!.toSorted()).toEqual(pinned.toSorted());

      const old = await token(id);
      expect(await token(id, old)).not.toBe(old);
      expect(auth.calls.refresh).toBe(1);
      // A renewed login keeps them.
      expect((await login(id)).origins!.toSorted()).toEqual(pinned.toSorted());
      await send('delete', `/${id}/connection`).expect(204);
      await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
    });

    it('asks an endpoint elsewhere whether it answers, not where it leads', async () => {
      auth.metadata = {
        authorization_endpoint: 'https://moving.example/authorize',
      };
      const { authorizationUrl } = await started();
      expect(new URL(authorizationUrl).host).toBe('moving.example');
      expect(connections).toBe(0);
    });

    it('fails with 41 tools, and still needs a login', async () => {
      const { plugin, authorizationUrl } = await started();
      mcp.setTools(Array.from({ length: 41 }, (_, i) => fakeTool(`t${i}`)));
      expect(await finished(authorizationUrl)).toEqual({
        pluginId: plugin.id,
        result: 'failed',
        reason: 'TOOLS_LIMIT',
      });
      expect(await row(plugin.id)).toMatchObject({
        status: 'needs_auth',
        tools: [],
        credential: null,
      });
      expect(warn.mock.calls).toEqual([
        [`Login of custom ${plugin.id} failed: TOOLS_LIMIT`],
      ]);
      await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
    });

    it('answers the same, to the byte, for a dead place to log in and an internal one', async () => {
      const answer = async () => {
        const { status, text, headers } = await add();
        const { date: _date, ...rest } = headers as Record<string, string>;
        return { status, text, headers: rest };
      };
      await auth.close();
      const dead = await answer();
      expect(dead).toMatchObject({
        status: 502,
        text: '{"code":"PLUGIN_UNREACHABLE"}',
      });
      auth = await startFakeAuthServer(LOGIN);
      publicHosts.set('login.example', new URL(auth.local).origin);

      const port = new URL(originOf(inside)).port;
      const places = [
        'https://nobody.example',
        'https://closed.example',
        `https://127.0.0.1:${port}`,
        `https://localhost:${port}`,
        `https://[::1]:${port}`,
        'https://10.0.0.1',
        'https://169.254.169.254',
        'https://inside.example',
        `http://127.0.0.1:${port}`,
        'http://login.example',
        'http://other.example',
      ];
      for (const place of places) {
        protect({ authServer: place });
        expect(await answer(), place).toEqual(dead);
      }
      expect(auth.requests).toEqual([]);

      protect();
      for (const endpoint of ENDPOINTS) {
        for (const place of places) {
          auth.metadata = { [endpoint]: `${place}/x` };
          expect(await answer(), `${endpoint} ${place}`).toEqual(dead);
        }
      }
      expect(auth.calls.register).toBe(0);
      expect(other.requests).toEqual([]);
      expect(connections).toBe(0);
      expect(await prisma.userPlugin.count()).toBe(0);
      expect(await prisma.pluginAuthFlow.count()).toBe(0);
    });

    it.each<[string, () => void]>([
      [
        'an auth server that fails',
        () => {
          auth.discovery = { status: 503, body: '{}' };
        },
      ],
      [
        'an auth server that hangs up',
        () => {
          auth.discovery = 'drop';
        },
      ],
      [
        'a registration that fails',
        () => {
          auth.registration = { status: 503, body: '{}' };
        },
      ],
    ])('502 PLUGIN_UNREACHABLE and no row for %s', async (_what, change) => {
      change();
      const res = await add().expect(502);
      expect(res.body).toEqual({ code: 'PLUGIN_UNREACHABLE' });
      expect(await prisma.userPlugin.count()).toBe(0);
    });

    it.each<[string, () => void]>([
      ['no OAuth metadata at all', () => protect({ authServer: null })],
      [
        'no metadata at its auth server',
        () => {
          auth.discovery = { status: 404, body: '{}' };
        },
      ],
      [
        'a page in place of the metadata',
        () => {
          auth.discovery = { status: 200, body: '<html></html>' };
        },
      ],
      [
        'no registration',
        () => {
          auth.metadata = { registration_endpoint: undefined };
        },
      ],
      [
        'a registration that is not for us',
        () => {
          auth.registration = oauthError('invalid_client_metadata', 403);
        },
      ],
      [
        'no PKCE',
        () => {
          auth.metadata = { code_challenge_methods_supported: undefined };
        },
      ],
      [
        'PKCE without S256',
        () => {
          auth.metadata = { code_challenge_methods_supported: ['plain'] };
        },
      ],
      // Says nothing about the endpoint beside it.
      [
        'no S256 and an internal endpoint',
        () => {
          auth.metadata = {
            code_challenge_methods_supported: ['plain'],
            token_endpoint: 'https://10.0.0.1/token',
          };
        },
      ],
    ])(
      '502 PLUGIN_AUTH_UNSUPPORTED and no row for %s',
      async (_what, change) => {
        change();
        const res = await add().expect(502);
        expect(res.body).toEqual({ code: 'PLUGIN_AUTH_UNSUPPORTED' });
        expect(await prisma.userPlugin.count()).toBe(0);
        expect(warn.mock.calls).toEqual([
          ['Starting a login of custom failed: AUTH_UNSUPPORTED'],
        ]);
      },
    );

    describe('that names another auth server after the login', () => {
      it.each<[string, () => void]>([
        ['the app', () => protect({ authServer: OTHER })],
        [
          'the app, inside our network',
          () => protect({ authServer: 'https://10.0.0.1' }),
        ],
        [
          'its auth server, for the tokens',
          () => {
            auth.metadata = { token_endpoint: `${OTHER}/token` };
          },
        ],
      ])(
        'sends no refresh there and needs a login: %s',
        async (_what, change) => {
          const id = await connected();
          const old = await token(id);
          change();
          await expect(token(id, old)).rejects.toMatchObject({
            code: 'NEEDS_AUTH',
          });
          expect(await row(id)).toMatchObject({
            status: 'needs_auth',
            credential: null,
          });
          expect(auth.calls.refresh).toBe(0);
          // It ends where it began.
          await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
          expect(auth.revocations.map((form) => form.token)).toContain(old);
          expect(other.requests).toEqual([]);
          expect(warn.mock.calls).toEqual([
            [`Token refresh of custom ${id} failed: FOREIGN_ORIGIN`],
          ]);
        },
      );

      it('sends no code there', async () => {
        const { authorizationUrl } = await started();
        protect({ authServer: OTHER });
        expect(await finished(authorizationUrl)).toMatchObject({
          result: 'failed',
        });
        expect(auth.calls.exchange).toBe(0);
        expect(other.requests).toEqual([]);
      });

      it.each(['/connection', ''])(
        'revokes at the pinned one only (DELETE /:id%s)',
        async (path) => {
          const id = await connected();
          protect({ authServer: OTHER });
          await send('delete', `/${id}${path}`).expect(204);
          await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
          expect(other.requests).toEqual([]);
        },
      );

      it('revokes where it was when the login began, though that moved', async () => {
        const id = await connected();
        auth.metadata = { revocation_endpoint: `${OTHER}/revoke` };
        await send('delete', `/${id}/connection`).expect(204);
        await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
        expect(other.requests).toEqual([]);
      });
    });

    it.each(['/connection', ''])(
      'revokes when the auth server only speaks OpenID (DELETE /:id%s)',
      async (path) => {
        auth.openIdOnly = true;
        const id = await connected();
        // Also after a refresh.
        await token(id, await token(id));
        await send('delete', `/${id}${path}`).expect(204);
        await vi.waitFor(() => expect(auth.revocations).toHaveLength(2));
      },
    );

    it('says so when a login cannot be revoked', async () => {
      auth.metadata = { revocation_endpoint: undefined };
      const id = await connected();
      await send('delete', `/${id}/connection`).expect(204);
      await vi.waitFor(() =>
        expect(warn.mock.calls).toEqual([
          [`Revoking the login of custom ${id} failed: NO_ENDPOINT`],
        ]),
      );
      expect(auth.calls.revoke).toBe(0);
    });

    it.each<[string, () => void]>([
      [
        'the app names no auth server for a while',
        () => protect({ authServer: null }),
      ],
      [
        'the auth server has no metadata for a while',
        () => {
          auth.discovery = { status: 404, body: '{}' };
        },
      ],
      [
        'the auth server is down',
        () => {
          auth.refresh = { status: 503, body: 'down' };
        },
      ],
    ])('keeps its login when %s', async (_what, change) => {
      auth.metadata = { token_endpoint: 'https://api.example/token' };
      const id = await connected();
      const old = await token(id);
      change();
      await expect(token(id, old)).rejects.toMatchObject({
        code: 'UNREACHABLE',
      });
      expect(await row(id)).toMatchObject({
        status: 'ready',
        credential: expect.anything(),
      });
    });

    it('is connected later when it did not want a login at first', async () => {
      mcp.protect(null);
      const { plugin } = (await add().expect(201)).body as InstallResult;
      expect(plugin).toMatchObject({ status: 'ready', auth: 'none' });
      protect();
      await openPage(plugin.id);
      await vi.waitFor(async () =>
        expect((await row(plugin.id)).status).toBe('needs_auth'),
      );
      expect((await row(plugin.id)).tools).toHaveLength(2);

      const { body } = await send('post', `/${plugin.id}/connect`).expect(200);
      expect(await finished(body.authorizationUrl as string)).toMatchObject({
        result: 'connected',
      });
      expect((await row(plugin.id)).status).toBe('ready');
    });

    describe('that had no login and answered 401 once', () => {
      /** Added without a login, one tool allowed, then lost. */
      const lost = async () => {
        mcp.protect(null);
        const { plugin } = (await add().expect(201)).body as InstallResult;
        await send('put', `/${plugin.id}/tools/look`, { rule: 'auto' }).expect(
          200,
        );
        protect({ authServer: null });
        await openPage(plugin.id);
        await vi.waitFor(async () =>
          expect((await row(plugin.id)).status).toBe('needs_auth'),
        );
        return plugin.id;
      };
      const connect = (id: string) => send('post', `/${id}/connect`);
      const asks = [
        ['connected', connect],
        ['added again', () => add()],
      ] as const;

      it.each(asks)('is ready when it works again: %s', async (_how, ask) => {
        const id = await lost();
        mcp.protect(null);
        mcp.setTools([fakeTool('look'), fakeTool('new')]);
        const { body } = await ask(id).expect(200);
        expect(body).toEqual({
          plugin: expect.objectContaining({
            id,
            status: 'ready',
            auth: 'none',
            connectedAt: null,
          }),
        });
        const page = await send('get', `/${id}`).expect(200);
        expect(page.body.plugin.tools).toMatchObject([
          { name: 'look', rule: 'auto' },
          { name: 'new', rule: 'ask' },
        ]);
        expect(auth.requests).toEqual([]);
      });

      it.each(asks)(
        '502 PLUGIN_AUTH_UNSUPPORTED while it still answers 401: %s',
        async (_how, ask) => {
          const id = await lost();
          const { body } = await ask(id).expect(502);
          expect(body).toEqual({ code: 'PLUGIN_AUTH_UNSUPPORTED' });
          expect((await row(id)).status).toBe('needs_auth');
        },
      );

      it.each(asks)(
        'goes to the login when only its calls want one: %s',
        async (_how, ask) => {
          mcp.protect(null);
          const { id } = ((await add().expect(201)).body as InstallResult)
            .plugin;
          await send('put', `/${id}/tools/look`, { rule: 'auto' }).expect(200);
          protect({
            accepts: (given, method) =>
              method !== 'tools/call' || auth.accepts(given),
          });
          const { userId } = await row(id);
          /** What the chat does with it. */
          const look = async () => {
            const tools = app.get(PluginToolsService);
            const turn = await tools.forTurn(userId, randomUUID());
            return turn!.tools[`x${id.slice(0, 8)}__look`]!.execute!(
              {},
              { toolCallId: 'c1', messages: [], context: {} },
            ) as Promise<string>;
          };
          await expect(look()).rejects.toMatchObject({
            outcome: 'needs_auth',
          });
          expect((await row(id)).status).toBe('needs_auth');

          const { body } = await ask(id).expect(200);
          expect(body.plugin).toMatchObject({ id, status: 'needs_auth' });
          expect(await finished(body.authorizationUrl as string)).toEqual({
            pluginId: id,
            result: 'connected',
          });
          expect(await look()).toBe('found');
        },
      );

      it.each(asks)('goes to the login it now has: %s', async (_how, ask) => {
        const id = await lost();
        protect();
        const { body } = await ask(id).expect(200);
        expect(body.plugin).toMatchObject({ id, status: 'needs_auth' });
        expect(await finished(body.authorizationUrl as string)).toEqual({
          pluginId: id,
          result: 'connected',
        });
      });

      it.each(asks)('stays lost while it is down: %s', async (_how, ask) => {
        const id = await lost();
        publicHosts.set('app.example', publicHosts.get('closed.example')!);
        const { body } = await ask(id).expect(502);
        expect(body).toEqual({ code: 'PLUGIN_UNREACHABLE' });
        expect(await row(id)).toMatchObject({
          status: 'needs_auth',
          credential: null,
        });
        expect(warn.mock.calls.at(-1)).toEqual([
          `Starting a login of custom ${id} failed: UNREACHABLE`,
        ]);
      });

      it('stays lost when it goes down before it gives its tools', async () => {
        const id = await lost();
        vi.spyOn(app.get(McpClientService), 'listTools').mockRejectedValueOnce(
          new PluginCallError('UNREACHABLE', 'SECRET'),
        );
        const { body } = await connect(id).expect(502);
        expect(body).toEqual({ code: 'PLUGIN_UNREACHABLE' });
        expect((await row(id)).status).toBe('needs_auth');
        expect(warn.mock.calls.at(-1)).toEqual([
          `Connect of custom ${id} failed: UNREACHABLE`,
        ]);
      });

      it.each([
        ['open', () => mcp.protect(null)],
        ['still behind the login', () => protect({ authServer: null })],
      ])(
        'keeps a login that is finished meanwhile, the app being %s',
        async (_what, change) => {
          const id = await lost();
          protect();
          const { body } = await connect(id).expect(200);
          change();

          let loggedInAt: Date | undefined;
          const client = app.get(McpClientService);
          const listTools = client.listTools.bind(client);
          vi.spyOn(client, 'listTools').mockImplementationOnce(
            async (target) => {
              const answer = await listTools(target).catch(
                (error: unknown) => error as Error,
              );
              protect();
              await finished(body.authorizationUrl as string);
              loggedInAt = (await row(id)).toolsAt;
              if (answer instanceof Error) throw answer;
              return answer;
            },
          );
          const second = await connect(id).expect(200);
          expect(second.body).toEqual({
            plugin: expect.objectContaining({
              id,
              status: 'ready',
              auth: 'oauth',
              connectedAt: expect.any(String),
            }),
          });
          expect((await row(id)).toolsAt).toEqual(loggedInAt);
        },
      );
    });
  },
);
