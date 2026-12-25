import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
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
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import type { PluginPackage } from '../../src/modules/plugins/package-loader.js';
import { McpClientService } from '../../src/modules/plugins/mcp-client.service.js';
import { PackagesService } from '../../src/modules/plugins/packages.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { startFakeMcp } from '../utils/fake-mcp.js';
import type { FakeTool } from '../utils/fake-mcp.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const fakeTool = (name: string): FakeTool => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object', properties: {} },
  run: () => 'ok',
});

const pkg = (
  id: string,
  url: string,
  extra: Partial<PluginPackage> = {},
): PluginPackage => ({
  id,
  name: id.toUpperCase(),
  description: `${id} in short`,
  about: `${id} at length`,
  url,
  auth: 'none',
  authOrigins: [],
  skills: [],
  tools: [
    { name: 'search', label: 'Tìm', access: 'read' },
    { name: 'open', label: 'Mở', access: 'read' },
  ],
  ...extra,
});

describe.skipIf(!hasDb)('/api/plugins (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let packages: PackagesService;
  let fake: Awaited<ReturnType<typeof startFakeMcp>>;
  let deadUrl: string;
  let cookieA: string;
  let cookieB: string;
  let userA: string;

  const server = () => app.getHttpServer();
  const get = (cookie: string, path = '') =>
    request(server()).get(`/api/plugins${path}`).set('Cookie', cookie);
  const install = (cookie: string, catalogId: unknown) =>
    request(server())
      .post('/api/plugins')
      .set('Cookie', cookie)
      .send({ catalogId });
  const patch = (cookie: string, id: string, body: object) =>
    request(server())
      .patch(`/api/plugins/${id}`)
      .set('Cookie', cookie)
      .send(body);
  const del = (cookie: string, id: string) =>
    request(server()).delete(`/api/plugins/${id}`).set('Cookie', cookie);
  const made = async (cookie: string, id = 'alpha'): Promise<InstalledPlugin> =>
    (await install(cookie, id).expect(201)).body.plugin as InstalledPlugin;
  /** Rows without a package, past the rate limit of the route. */
  const seed = (count: number, userId = userA) =>
    prisma.userPlugin.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        userId,
        catalogId: `seed-${i}`,
        name: `Seed ${i}`,
        tools: [],
        toolsAt: new Date(),
      })),
    });
  const rows = (userId = userA) =>
    prisma.userPlugin.findMany({ where: { userId } });
  /**
   * Holds two installs until both asked their app, so both are past the first
   * look and meet at the transaction.
   */
  const meetAtTheApp = () => {
    const mcp = app.get(McpClientService);
    const listTools = mcp.listTools.bind(mcp);
    let waiting = 2;
    let release!: () => void;
    const both = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(mcp, 'listTools').mockImplementation(async (url) => {
      const tools = await listTools(url);
      if (--waiting === 0) release();
      await both;
      return tools;
    });
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    packages = app.get(PackagesService);
    fake = await startFakeMcp();
    const dead = await startFakeMcp();
    deadUrl = dead.url;
    await dead.close();
    await resetDb(prisma);
    cookieA = await registerUser(app, 'plugin-a@example.com');
    cookieB = await registerUser(app, 'plugin-b@example.com');
    userA = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'plugin-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    await prisma.userPlugin.deleteMany();
    fake.setTools([fakeTool('search'), fakeTool('open'), fakeTool('wipe')]);
    packages.overrideForTests([pkg('alpha', fake.url), pkg('beta', fake.url)]);
    // Its shutdown hook is the only thing that empties all the counters.
    app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await fake.close();
    await app.close();
  });

  it('401 without the cookie on every route', async () => {
    const id = randomUUID();
    await request(server()).get('/api/plugins/catalog').expect(401);
    await request(server()).get('/api/plugins').expect(401);
    await request(server()).get(`/api/plugins/${id}`).expect(401);
    await request(server())
      .post('/api/plugins')
      .send({ catalogId: 'alpha' })
      .expect(401);
    await request(server())
      .patch(`/api/plugins/${id}`)
      .send({ enabled: false })
      .expect(401);
    await request(server()).delete(`/api/plugins/${id}`).expect(401);
  });

  it('shows the catalog, with installedId for its owner only', async () => {
    const plugin = await made(cookieA);
    const mine = (await get(cookieA, '/catalog').expect(200)).body.plugins;
    expect(mine).toEqual([
      {
        id: 'alpha',
        name: 'ALPHA',
        description: 'alpha in short',
        about: 'alpha at length',
        host: '127.0.0.1',
        auth: 'none',
        tools: [
          { name: 'search', label: 'Tìm', access: 'read' },
          { name: 'open', label: 'Mở', access: 'read' },
        ],
        skills: [],
        installedId: plugin.id,
      },
      expect.objectContaining({ id: 'beta', installedId: null }),
    ]);
    const theirs = (await get(cookieB, '/catalog').expect(200)).body.plugins;
    expect(
      theirs.map((p: { installedId: string | null }) => p.installedId),
    ).toEqual([null, null]);
  });

  it('installs with only the tools of the package, then answers 200', async () => {
    const plugin = await made(cookieA);
    expect(plugin).toEqual({
      id: expect.any(String),
      catalogId: 'alpha',
      name: 'ALPHA',
      description: 'alpha in short',
      host: '127.0.0.1',
      enabled: true,
      status: 'ready',
      supported: true,
      auth: 'none',
      connectedAt: null,
      createdAt: expect.any(String),
      skills: [],
    });
    const [row] = await rows();
    expect(row!.url).toBeNull();
    expect(row!.tools).toEqual(
      ['search', 'open'].map((name) => ({
        name,
        description: `does ${name}`,
        inputSchema: { type: 'object', properties: {} },
      })),
    );

    const again = await install(cookieA, 'alpha').expect(200);
    expect(again.body.plugin).toEqual(plugin);
    expect(await rows()).toHaveLength(1);
  });

  it('leaves one row after two parallel installs, both 2xx', async () => {
    meetAtTheApp();
    const [a, b] = await Promise.all([
      install(cookieA, 'alpha'),
      install(cookieA, 'alpha'),
    ]);
    expect([a.status, b.status].toSorted((x, y) => x - y)).toEqual([200, 201]);
    expect(a.body.plugin.id).toBe(b.body.plugin.id);
    expect(await rows()).toHaveLength(1);
  });

  it('404 for an unknown catalogId, 400 without one', async () => {
    const res = await install(cookieA, 'nope').expect(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND' });
    for (const bad of [undefined, '', 7]) {
      const refused = await install(cookieA, bad).expect(400);
      expect(refused.body.fields).toEqual({ catalogId: 'REQUIRED' });
    }
  });

  it('502 PLUGIN_UNREACHABLE and no row when the app is down', async () => {
    packages.overrideForTests([pkg('alpha', deadUrl)]);
    const res = await install(cookieA, 'alpha').expect(502);
    expect(res.body).toEqual({ code: 'PLUGIN_UNREACHABLE' });
    expect(await rows()).toHaveLength(0);
  });

  it('installs an app whose schema holds what jsonb refuses', async () => {
    const bad = '\u0000\ud800';
    fake.setTools([
      {
        ...fakeTool('search'),
        inputSchema: {
          type: 'object',
          properties: { [`q${bad}`]: { type: 'string', enum: [`a${bad}`] } },
        },
      },
    ]);
    await made(cookieA);
    const [row] = await rows();
    expect(row!.tools).toEqual([
      expect.objectContaining({
        inputSchema: {
          type: 'object',
          properties: { q: { type: 'string', enum: ['a'] } },
        },
      }),
    ]);
  });

  it.each([
    ['UNREACHABLE', 'the app is down'],
    ['NO_TOOLS', 'the app has none of the tools'],
    ['TOOLS_TOO_LARGE', 'a schema of the app is too large'],
  ])('logs the package and %s only when %s', async (code) => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const error = vi.spyOn(Logger.prototype, 'error');
    if (code === 'NO_TOOLS') fake.setTools([fakeTool('wipe')]);
    else if (code === 'TOOLS_TOO_LARGE') {
      const inputSchema = { type: 'object', title: 'x'.repeat(16_000) };
      fake.setTools([{ ...fakeTool('search'), inputSchema }]);
    } else packages.overrideForTests([pkg('alpha', deadUrl)]);

    const res = await install(cookieA, 'alpha').expect(502);

    expect(res.body).toEqual({ code: 'PLUGIN_UNREACHABLE' });
    expect(await rows()).toHaveLength(0);
    expect(warn.mock.calls).toEqual([[`Install of alpha failed: ${code}`]]);
    // The filter logs every 502; it must not name the app's address either.
    expect(JSON.stringify(error.mock.calls)).not.toContain('127.0.0.1');
  });

  it('leaves out a tool the app does not have', async () => {
    fake.setTools([fakeTool('open')]);
    const plugin = await made(cookieA);
    const [row] = await rows();
    expect(row!.tools).toEqual([expect.objectContaining({ name: 'open' })]);
    const detail = (await get(cookieA, `/${plugin.id}`).expect(200)).body;
    expect(detail.plugin).toEqual({
      ...plugin,
      about: 'alpha at length',
      tools: [{ name: 'open', label: 'Mở', access: 'read', rule: 'auto' }],
    });
  });

  it('refreshes the tools when the owner opens the page, not for others', async () => {
    fake.setTools([fakeTool('open')]);
    const { id } = await made(cookieA);
    const old = new Date(Date.now() - 11 * 60_000);
    await prisma.userPlugin.update({ where: { id }, data: { toolsAt: old } });
    fake.setTools([fakeTool('search'), fakeTool('open')]);
    const listTools = vi.spyOn(app.get(McpClientService), 'listTools');

    await get(cookieB, `/${id}`).expect(404);
    expect(listTools).not.toHaveBeenCalled();

    // The answer does not wait for the app.
    const first = (await get(cookieA, `/${id}`).expect(200)).body.plugin;
    expect(first.tools).toHaveLength(1);
    await vi.waitFor(async () => {
      const { plugin } = (await get(cookieA, `/${id}`).expect(200)).body;
      expect(plugin.tools).toHaveLength(2);
    });
    await get(cookieA, `/${id}`).expect(200);
    expect(listTools).toHaveBeenCalledTimes(1);
  });

  it('502 and no row when the app has none of the tools', async () => {
    fake.setTools([fakeTool('wipe')]);
    const res = await install(cookieA, 'alpha').expect(502);
    expect(res.body).toEqual({ code: 'PLUGIN_UNREACHABLE' });
    expect(await rows()).toHaveLength(0);
  });

  it('409 LIMIT_REACHED for the 21st app, but not for one already installed', async () => {
    await seed(19);
    await made(cookieA);
    const res = await install(cookieA, 'beta').expect(409);
    expect(res.body).toEqual({ code: 'LIMIT_REACHED' });
    expect(await rows()).toHaveLength(20);
    await install(cookieA, 'alpha').expect(200);
    await made(cookieB, 'beta');
  });

  it('lets exactly one of two installs have the 20th place', async () => {
    await seed(19);
    meetAtTheApp();
    const results = await Promise.all([
      install(cookieA, 'alpha'),
      install(cookieA, 'beta'),
    ]);
    expect(results.map((r) => r.status).toSorted((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    expect(await rows()).toHaveLength(20);
  });

  it('lists by name and switches an app off and on', async () => {
    packages.overrideForTests([
      pkg('alpha', fake.url, { name: 'Zed' }),
      pkg('beta', fake.url, { name: 'Ant' }),
    ]);
    const zed = await made(cookieA, 'alpha');
    const ant = await made(cookieA, 'beta');
    expect((await get(cookieA).expect(200)).body).toEqual({
      plugins: [ant, zed],
    });

    const off = await patch(cookieA, zed.id, { enabled: false }).expect(200);
    expect(off.body).toEqual({ plugin: { ...zed, enabled: false } });
    const on = await patch(cookieA, zed.id, { enabled: true }).expect(200);
    expect(on.body).toEqual({ plugin: zed });
    for (const body of [{}, { enabled: 'no' }, { enabled: null }]) {
      const refused = await patch(cookieA, zed.id, body).expect(400);
      expect(refused.body.fields).toEqual({ enabled: 'REQUIRED' });
    }
  });

  it("404 for another user's app, which stays unchanged", async () => {
    const plugin = await made(cookieA);
    const res = await get(cookieB, `/${plugin.id}`).expect(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND' });
    await patch(cookieB, plugin.id, { enabled: false }).expect(404);
    await del(cookieB, plugin.id).expect(404);
    expect((await get(cookieB).expect(200)).body).toEqual({ plugins: [] });
    expect((await get(cookieA)).body).toEqual({ plugins: [plugin] });
  });

  it('404 for a malformed id', async () => {
    await get(cookieA, '/nope').expect(404);
    await patch(cookieA, 'nope', { enabled: false }).expect(404);
    await del(cookieA, 'nope').expect(404);
  });

  it('removes an app once', async () => {
    const plugin = await made(cookieA);
    await del(cookieA, plugin.id).expect(204);
    await del(cookieA, plugin.id).expect(404);
    expect(await rows()).toHaveLength(0);
  });

  it('keeps an app whose package is gone, unsupported and removable', async () => {
    const plugin = await made(cookieA);
    packages.overrideForTests([]);
    const gone = {
      ...plugin,
      description: '',
      host: '',
      supported: false,
    };
    expect((await get(cookieA).expect(200)).body).toEqual({ plugins: [gone] });
    expect((await get(cookieA, `/${plugin.id}`).expect(200)).body).toEqual({
      plugin: { ...gone, about: '', tools: [] },
    });
    await del(cookieA, plugin.id).expect(204);
  });

  it('says when an app was connected, and drops its login and rules with it', async () => {
    const plugin = await made(cookieA);
    const pluginId = plugin.id;
    const connectedAt = new Date('2026-12-20T03:00:00.000Z');
    await prisma.pluginCredential.create({
      data: { pluginId, secret: 'v1.x', connectedAt },
    });
    await prisma.pluginAuthFlow.create({
      data: {
        stateHash: 'a'.repeat(64),
        pluginId,
        secret: 'v1.y',
        expiresAt: connectedAt,
      },
    });
    await prisma.pluginToolRule.create({
      data: { pluginId, toolName: 'search', rule: 'ask', fingerprint: 'f' },
    });

    const connected = {
      ...plugin,
      connectedAt: connectedAt.toISOString(),
    };
    expect((await get(cookieA).expect(200)).body).toEqual({
      plugins: [connected],
    });
    expect((await install(cookieA, 'alpha').expect(200)).body).toEqual({
      plugin: connected,
    });
    const off = await patch(cookieA, pluginId, { enabled: false }).expect(200);
    expect(off.body.plugin).toEqual({ ...connected, enabled: false });
    const detail = (await get(cookieA, `/${pluginId}`).expect(200)).body;
    expect(detail.plugin.connectedAt).toBe(connectedAt.toISOString());

    await del(cookieA, pluginId).expect(204);
    expect(await prisma.pluginCredential.count()).toBe(0);
    expect(await prisma.pluginAuthFlow.count()).toBe(0);
    expect(await prisma.pluginToolRule.count()).toBe(0);
  });

  it('removes the rows with the user, the app and the conversation', async () => {
    const cookie = await registerUser(app, 'plugin-c@example.com');
    const { id: userId } = await prisma.user.findUniqueOrThrow({
      where: { email: 'plugin-c@example.com' },
    });
    const alpha = await made(cookie, 'alpha');
    const beta = await made(cookie, 'beta');
    const conversation = () =>
      prisma.conversation.create({
        data: {
          id: randomUUID(),
          userId,
          title: 't',
          lastMessageAt: new Date(),
        },
      });
    const first = await conversation();
    const second = await conversation();
    await prisma.conversationPluginOff.createMany({
      data: [first, second].flatMap((c) =>
        [alpha, beta].map((p) => ({ conversationId: c.id, pluginId: p.id })),
      ),
    });

    await del(cookie, alpha.id).expect(204);
    expect(await prisma.conversationPluginOff.count()).toBe(2);
    await prisma.conversation.delete({ where: { id: first.id } });
    expect(await prisma.conversationPluginOff.count()).toBe(1);
    await prisma.user.delete({ where: { id: userId } });
    expect(await prisma.conversationPluginOff.count()).toBe(0);
    expect(await rows(userId)).toHaveLength(0);
  });

  it('429 for the 11th install in a minute, counted per user', async () => {
    for (let i = 0; i < 10; i++) {
      await install(cookieA, 'nope').expect(404);
    }
    const res = await install(cookieA, 'alpha').expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
    // Same address, another account; reading and signing in are not counted.
    await made(cookieB);
    await get(cookieA).expect(200);
    await request(server())
      .post('/api/auth/login')
      .send({ email: 'plugin-a@example.com', password: 'matkhau2026' })
      .expect(200);
  });
});
