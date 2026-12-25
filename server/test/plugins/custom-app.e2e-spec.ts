import 'reflect-metadata';
import dns from 'node:dns';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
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
import type { InstalledPlugin } from '@ai-chatbot/shared';
import type { Env } from '../../src/config/env.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { McpClientService } from '../../src/modules/plugins/mcp-client.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { startFakeMcp } from '../utils/fake-mcp.js';
import type { FakeTool } from '../utils/fake-mcp.js';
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

const URL_A = 'https://app.example/mcp?key=SECRET-KEY';
const NAME = 'Sổ tay SECRET-NAME';

const fakeTool = (name: string, extra: Partial<FakeTool> = {}): FakeTool => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object', properties: {} },
  run: () => 'ok',
  ...extra,
});
const many = (count: number) =>
  Array.from({ length: count }, (_, i) => fakeTool(`t${i}`));

describe.skipIf(!hasDb)('an app added by its address (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let fake: Awaited<ReturnType<typeof startFakeMcp>>;
  let web: Server;
  let cookieA: string;
  let cookieB: string;
  let userA: string;
  /** Requests that reached a page of `web`. */
  let visits: string[];

  const add = (body: object = {}, cookie = cookieA) =>
    request(app.getHttpServer())
      .post('/api/plugins')
      .set('Cookie', cookie)
      .send({ name: NAME, url: URL_A, ...body });
  const get = (path = '', cookie = cookieA) =>
    request(app.getHttpServer())
      .get(`/api/plugins${path}`)
      .set('Cookie', cookie);
  const added = async (body?: object, cookie?: string) =>
    (await add(body, cookie).expect(201)).body.plugin as InstalledPlugin;
  const rows = () => prisma.userPlugin.findMany();
  // Its shutdown hook is the only thing that empties all the counters.
  const forgetRequests = () =>
    app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
  /** Holds two installs until both have asked their app. */
  const meetAtTheApp = () => {
    const mcp = app.get(McpClientService);
    const listTools = mcp.listTools.bind(mcp);
    let waiting = 2;
    let release!: () => void;
    const both = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(mcp, 'listTools').mockImplementation(async (target) => {
      const tools = await listTools(target);
      if (--waiting === 0) release();
      await both;
      return tools;
    });
  };

  beforeAll(async () => {
    app = await createTestApp();
    // The door to this machine is shut, as outside the tests.
    const { fetch } = new McpClientService({
      NODE_ENV: 'production',
    } as Env) as unknown as { fetch: typeof globalThis.fetch };
    Object.assign(app.get(McpClientService), { fetch });
    prisma = app.get(PrismaService);
    fake = await startFakeMcp();
    web = createServer((req, res) => {
      visits.push(req.url ?? '');
      if (req.url === '/page') {
        res
          .writeHead(200, { 'content-type': 'text/html' })
          .end('<html></html>');
      } else if (req.url === '/sse') {
        // An app of the older transport: it only takes GET here.
        res.writeHead(405).end();
      } else {
        const location =
          req.url === '/to-metadata'
            ? 'https://169.254.169.254/latest/meta-data'
            : `${new URL(fake.url).origin}/mcp`;
        res.writeHead(307, { location }).end();
      }
    });
    await new Promise<void>((resolve) => web.listen(0, '127.0.0.1', resolve));
    const dead = await startFakeMcp();
    publicHosts
      .set('app.example', new URL(fake.url).origin)
      .set('other.example', new URL(fake.url).origin)
      .set(
        'web.example',
        `http://127.0.0.1:${(web.address() as AddressInfo).port}`,
      )
      .set('closed.example', new URL(dead.url).origin);
    await dead.close();
    await resetDb(prisma);
    cookieA = await registerUser(app, 'custom-a@example.com');
    cookieB = await registerUser(app, 'custom-b@example.com');
    userA = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'custom-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    await prisma.userPlugin.deleteMany();
    fake.setTools([
      fakeTool('look', { annotations: { readOnlyHint: true } }),
      fakeTool('save'),
    ]);
    fake.setPageSize(Infinity);
    fake.protect(null);
    fake.methods.length = 0;
    visits = [];
    forgetRequests();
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
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    publicHosts.clear();
    web.closeAllConnections();
    web.close();
    await fake.close();
    await app.close();
  });

  it('is ready with every tool asking, and shows its host only', async () => {
    const res = await add({
      name: `  ${NAME}\u0000 `,
      url: `  ${URL_A}\n`,
    }).expect(201);
    expect(res.body).toEqual({
      plugin: {
        id: expect.any(String),
        catalogId: null,
        name: NAME,
        description: '',
        host: 'app.example',
        enabled: true,
        status: 'ready',
        supported: true,
        auth: 'none',
        connectedAt: null,
        createdAt: expect.any(String),
        skills: [],
      },
    });
    const { plugin } = res.body as { plugin: InstalledPlugin };
    expect(await rows()).toMatchObject([{ catalogId: null, url: URL_A }]);

    const detail = await get(`/${plugin.id}`).expect(200);
    expect(detail.body.plugin).toEqual({
      ...plugin,
      about: '',
      tools: [
        {
          name: 'look',
          label: 'look',
          access: 'write',
          declaredReadOnly: true,
          rule: 'ask',
        },
        { name: 'save', label: 'save', access: 'write', rule: 'ask' },
      ],
    });
    const list = await get().expect(200);
    expect(list.body).toEqual({ plugins: [plugin] });
    for (const { text } of [res, detail, list]) {
      expect(text).not.toContain('SECRET-KEY');
      expect(text).not.toContain('/mcp');
    }
    // The marketplace knows nothing of it.
    expect((await get('/catalog').expect(200)).text).not.toContain(NAME);
  });

  it('is switched, given rights and removed like any app, by its owner only', async () => {
    const { id } = await added();
    const send = (
      method: 'put' | 'patch' | 'delete',
      path: string,
      body: object,
      cookie: string,
    ) =>
      request(app.getHttpServer())
        [method](`/api/plugins/${id}${path}`)
        .set('Cookie', cookie)
        .send(body);
    for (const [method, path, body] of [
      ['put', '/tools/look', { rule: 'auto' }],
      ['patch', '', { enabled: false }],
      ['delete', '', {}],
    ] as const) {
      await send(method, path, body, cookieB).expect(404);
    }
    await get(`/${id}`, cookieB).expect(404);

    const ruled = await send(
      'put',
      '/tools/look',
      { rule: 'auto' },
      cookieA,
    ).expect(200);
    expect(ruled.body.tool).toEqual({
      name: 'look',
      label: 'look',
      access: 'write',
      declaredReadOnly: true,
      rule: 'auto',
    });
    await send('put', '/tools/nope', { rule: 'auto' }, cookieA).expect(404);
    const off = await send('patch', '', { enabled: false }, cookieA);
    expect(off.body.plugin).toMatchObject({ enabled: false, supported: true });
    // It has no login to end.
    await request(app.getHttpServer())
      .delete(`/api/plugins/${id}/connection`)
      .set('Cookie', cookieA)
      .expect(400);
    await send('delete', '', {}, cookieA).expect(204);
    expect(await rows()).toEqual([]);
  });

  it('gives the app that is there for the same address, not for another user', async () => {
    const plugin = await added();
    const again = await add({
      name: 'Tên khác',
      url: URL_A.replace('https://app.example', ' HTTPS://APP.example:443'),
    }).expect(200);
    expect(again.body).toEqual({ plugin });
    expect(await rows()).toHaveLength(1);
    // Another query is another address.
    expect((await added({ url: `${URL_A}2` })).id).not.toBe(plugin.id);
    expect((await added({}, cookieB)).id).not.toBe(plugin.id);
  });

  it('leaves one row when it is sent twice at once', async () => {
    meetAtTheApp();
    const [a, b] = await Promise.all([add(), add()]);
    expect([a.status, b.status].toSorted((x, y) => x - y)).toEqual([200, 201]);
    expect(a.body.plugin).toEqual(b.body.plugin);
    expect(await rows()).toHaveLength(1);
  });

  it('takes 40 tools over several pages, and refuses 41', async () => {
    fake.setPageSize(15);
    fake.setTools(many(41));
    const res = await add().expect(400);
    expect(res.body).toEqual({ code: 'PLUGIN_TOOLS_LIMIT' });
    expect(await rows()).toEqual([]);

    fake.setTools(many(40));
    const { id } = await added();
    const detail = await get(`/${id}`).expect(200);
    expect(detail.body.plugin.tools).toHaveLength(40);
  });

  it.each<[string, string, () => void]>([
    ['a web page', 'https://web.example/page', () => undefined],
    [
      'an app of the older transport',
      'https://web.example/sse',
      () => undefined,
    ],
    ['an app without tools', URL_A, () => fake.setTools([])],
    [
      'an app whose definitions are too large to read',
      URL_A,
      () =>
        fake.setTools([
          fakeTool('a', {
            inputSchema: { type: 'object', title: 'x'.repeat(16_000) },
          }),
        ]),
    ],
  ])('502 PLUGIN_NOT_MCP and no row for %s', async (_what, url, prepare) => {
    prepare();
    const res = await add({ url }).expect(502);
    expect(res.body).toEqual({ code: 'PLUGIN_NOT_MCP' });
    expect(await rows()).toEqual([]);
  });

  it('502 PLUGIN_AUTH_UNSUPPORTED and no row for an app that wants a login', async () => {
    fake.protect({
      authServer: 'https://login.example',
      accepts: () => false,
    });
    const res = await add().expect(502);
    expect(res.body).toEqual({ code: 'PLUGIN_AUTH_UNSUPPORTED' });
    expect(await rows()).toEqual([]);
  });

  it('answers the same, to the byte, for a dead address and an internal one', async () => {
    const { port } = new URL(fake.url);
    const answerTo = async (url: string) => {
      forgetRequests();
      const { status, text, headers } = await add({ url });
      const { date: _date, ...rest } = headers as Record<string, string>;
      return { status, text, headers: rest };
    };
    const dead = await answerTo('https://closed.example/mcp');
    expect(dead).toMatchObject({
      status: 502,
      text: '{"code":"PLUGIN_UNREACHABLE"}',
    });
    for (const url of [
      'https://nobody.example/mcp',
      // Something does listen there.
      `https://127.0.0.1:${port}/mcp`,
      `https://localhost:${port}/mcp`,
      `https://[::ffff:127.0.0.1]:${port}/mcp`,
      'https://127.0.0.1/mcp',
      'https://10.0.0.1/mcp',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/mcp',
      'https://2130706433/mcp',
      'https://inside.example/mcp',
      'https://web.example/to-metadata',
      'https://web.example/to-the-fake',
    ]) {
      expect(await answerTo(url), url).toEqual(dead);
    }
    // The redirects were met, and followed by nobody.
    expect(new Set(visits)).toEqual(new Set(['/to-metadata', '/to-the-fake']));
    expect(fake.methods).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it.each<[string, object, object]>([
    ['http', { url: 'http://app.example/mcp' }, { url: 'URL_INVALID' }],
    [
      'a login in it',
      { url: 'https://a:b@app.example' },
      { url: 'URL_INVALID' },
    ],
    ['no address', { url: undefined }, { url: 'REQUIRED' }],
    ['a blank address', { url: '  ' }, { url: 'REQUIRED' }],
    ['a number', { url: 7 }, { url: 'REQUIRED' }],
    ['no name', { name: undefined }, { name: 'REQUIRED' }],
    ['a blank name', { name: ' \u0000 ' }, { name: 'REQUIRED' }],
    ['61 characters', { name: '😀'.repeat(61) }, { name: 'NAME_INVALID' }],
    ['both forms', { catalogId: 'context7' }, { catalogId: 'REQUIRED' }],
    ['both, one empty', { catalogId: '' }, { catalogId: 'REQUIRED' }],
    [
      'neither form',
      { name: undefined, url: undefined },
      { catalogId: 'REQUIRED' },
    ],
  ])('400 for %s, before anybody is asked', async (_what, body, fields) => {
    const res = await add(body).expect(400);
    expect(res.body).toEqual({ code: 'VALIDATION_FAILED', fields });
    expect(fake.methods).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it('takes a name of 60 characters', async () => {
    const name = '😀'.repeat(60);
    expect((await added({ name })).name).toBe(name);
  });

  it('409 LIMIT_REACHED for the 21st app, but not for one already there', async () => {
    await prisma.userPlugin.createMany({
      data: Array.from({ length: 19 }, (_, i) => ({
        userId: userA,
        url: `https://seed-${i}.example/`,
        name: `Seed ${i}`,
        tools: [],
        toolsAt: new Date(),
      })),
    });
    meetAtTheApp();
    const results = await Promise.all([
      add(),
      add({ url: 'https://other.example/mcp' }),
    ]);
    expect(results.map((r) => r.status).toSorted((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    expect(results.find((r) => r.status === 409)!.body).toEqual({
      code: 'LIMIT_REACHED',
    });
    expect(await rows()).toHaveLength(20);
    await add({ url: 'https://seed-3.example' }).expect(200);
  });

  it('429 for the 11th request in a minute', async () => {
    for (let i = 0; i < 10; i++) await add({ url: 'https://127.0.0.1/' });
    const res = await add().expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });

  it('logs neither the address nor the name', async () => {
    const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map(
      (level) =>
        vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
    );
    const logged = () => JSON.stringify(spies.map((spy) => spy.mock.calls));
    const secret = 'https://closed.example/SECRET-PATH';
    await add({ url: secret }).expect(502);
    await add({ url: secret.replace('https', 'http') }).expect(400);
    fake.setTools(many(41));
    await add().expect(400);
    fake.setTools([]);
    await add().expect(502);
    fake.setTools([fakeTool('SECRET-TOOL')]);
    const { id } = await added();

    fake.setTools([]);
    await prisma.userPlugin.update({
      where: { id },
      data: { toolsAt: new Date(0) },
    });
    await get(`/${id}`).expect(200);
    await vi.waitFor(() => expect(logged()).toContain('Refresh of'));

    expect(spies[1]!.mock.calls.map(([line]) => line as string)).toEqual([
      'Install of custom failed: UNREACHABLE',
      'Install of custom failed: TOOLS_LIMIT',
      'Install of custom failed: NO_TOOLS',
      `Refresh of custom ${id} failed: NO_TOOLS`,
    ]);
    expect(logged()).not.toMatch(/SECRET|\.example/);
  });
});
