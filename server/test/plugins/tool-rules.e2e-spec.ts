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
import type { ToolSet } from 'ai';
import type { InstalledPluginDetail, ToolRule } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { packageSource } from '../../src/modules/plugins/app-source.js';
import { PackagesService } from '../../src/modules/plugins/packages.service.js';
import { PluginToolsService } from '../../src/modules/plugins/plugin-tools.service.js';
import { PluginsService } from '../../src/modules/plugins/plugins.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { startFakeMcp } from '../utils/fake-mcp.js';
import type { FakeTool } from '../utils/fake-mcp.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const TOOLS = [
  { name: 'search', label: 'Tìm', access: 'read' },
  { name: 'pages/save', label: 'Lưu', access: 'write' },
  { name: 'wipe', label: 'Xoá', access: 'delete' },
] as const;
const fakeTool = (
  name: string,
  over: Partial<Pick<FakeTool, 'description' | 'inputSchema'>> = {},
): FakeTool => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
  run: () => 'done',
  ...over,
});

describe.skipIf(!hasDb)('rights of tools (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let fake: Awaited<ReturnType<typeof startFakeMcp>>;
  let cookieA: string;
  let cookieB: string;
  let userA: string;
  let id: string;

  const http = () => request(app.getHttpServer());
  const put = (
    name: string,
    body: object,
    { cookie = cookieA, plugin = id } = {},
  ) =>
    http()
      .put(`/api/plugins/${plugin}/tools/${encodeURIComponent(name)}`)
      .set('Cookie', cookie)
      .send(body);
  const rules = async (): Promise<Record<string, ToolRule | null>> => {
    const { body } = await http()
      .get(`/api/plugins/${id}`)
      .set('Cookie', cookieA)
      .expect(200);
    const { tools } = body.plugin as InstalledPluginDetail;
    return Object.fromEntries(tools.map((tool) => [tool.name, tool.rule]));
  };
  /** Asks the app for its tools again and waits for them. */
  const refresh = async (...tools: FakeTool[]) => {
    fake.setTools(tools);
    const { toolsAt } = await prisma.userPlugin.findUniqueOrThrow({
      where: { id },
    });
    const pkg = app.get(PackagesService).find('alpha')!;
    app.get(PluginsService).refreshTools(id, packageSource(pkg));
    await vi.waitFor(async () => {
      const row = await prisma.userPlugin.findUniqueOrThrow({ where: { id } });
      expect(row.toolsAt).not.toEqual(toolsAt);
    });
  };
  const turn = (conversationId: string = randomUUID()) =>
    app.get(PluginToolsService).forTurn(userA, conversationId);

  const executed = async (tools: ToolSet, name: string): Promise<unknown> =>
    tools[name]!.execute!({}, { toolCallId: 'c1', messages: [], context: {} });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    fake = await startFakeMcp();
    await resetDb(prisma);
    cookieA = await registerUser(app, 'rules-a@example.com');
    cookieB = await registerUser(app, 'rules-b@example.com');
    userA = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'rules-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await prisma.userPlugin.deleteMany();
    fake.calls.length = 0;
    app.get(PackagesService).overrideForTests([
      {
        id: 'alpha',
        name: 'Alpha',
        description: '',
        about: '',
        url: fake.url,
        auth: 'none',
        authOrigins: [],
        skills: [],
        tools: [...TOOLS],
      },
    ]);
    const stored = TOOLS.map(({ name }) => {
      const { description, inputSchema } = fakeTool(name);
      return { name, description, inputSchema: inputSchema as object };
    });
    const row = await prisma.userPlugin.create({
      data: {
        userId: userA,
        catalogId: 'alpha',
        name: 'Alpha',
        tools: stored,
        toolsAt: new Date(),
      },
    });
    id = row.id;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await fake.close();
    await app.close();
  });

  it('starts with the defaults, then keeps each rule that is set', async () => {
    expect(await rules()).toEqual({
      search: 'auto',
      'pages/save': 'ask',
      wipe: 'ask',
    });
    for (const rule of ['auto', 'block', 'ask'] as const) {
      const res = await put('pages/save', { rule }).expect(200);
      expect(res.body).toEqual({ tool: { ...TOOLS[1], rule } });
      expect(await rules()).toEqual({
        search: 'auto',
        'pages/save': rule,
        wipe: 'ask',
      });
    }
    expect(await prisma.pluginToolRule.count()).toBe(1);
  });

  it('takes the same rule from many requests at once', async () => {
    const all = await Promise.all(
      Array.from({ length: 5 }, () => put('wipe', { rule: 'block' })),
    );
    expect(all.map((res) => res.status)).toEqual(Array(5).fill(200));
    expect(await prisma.pluginToolRule.count()).toBe(1);
  });

  it.each([{ rule: 'always' }, { rule: null }, { rule: ['auto'] }, {}])(
    '400 for %j',
    async (body) => {
      const res = await put('search', body).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(await prisma.pluginToolRule.count()).toBe(0);
    },
  );

  it('404 for the app of another user, an unknown app or tool', async () => {
    const body = { rule: 'auto' };
    await put('search', body, { cookie: cookieB }).expect(404);
    await put('search', body, { plugin: randomUUID() }).expect(404);
    await put('search', body, { plugin: 'nope' }).expect(404);
    await put('nope', body).expect(404);
    // In the package, but the app does not have it; and the other way round.
    await refresh(fakeTool('search'), fakeTool('extra'));
    await put('wipe', body).expect(404);
    await put('extra', body).expect(404);
    app.get(PackagesService).overrideForTests([]);
    await put('search', body).expect(404);
    expect(await prisma.pluginToolRule.count()).toBe(0);
  });

  it('401 without the cookie', async () => {
    await http().put(`/api/plugins/${id}/tools/search`).expect(401);
  });

  it('asks again after the tool changed, until the user says so again', async () => {
    await put('search', { rule: 'auto' }).expect(200);
    await put('pages/save', { rule: 'auto' }).expect(200);
    await put('wipe', { rule: 'block' }).expect(200);

    // The same definitions: jsonb keeps its own order of keys.
    await refresh(...TOOLS.map(({ name }) => fakeTool(name)));
    expect(await rules()).toEqual({
      search: 'auto',
      'pages/save': 'auto',
      wipe: 'block',
    });

    await refresh(
      fakeTool('search', { description: 'something else' }),
      fakeTool('pages/save', { inputSchema: { type: 'object' } }),
      fakeTool('wipe', { description: 'something else' }),
    );
    expect(await rules()).toEqual({
      search: 'ask',
      'pages/save': 'ask',
      wipe: 'block',
    });

    await put('pages/save', { rule: 'auto' }).expect(200);
    expect(await rules()).toMatchObject({ 'pages/save': 'auto' });
  });

  it('gives a turn the rules, and lets only an approved call through', async () => {
    await put('wipe', { rule: 'block' }).expect(200);
    const given = (await turn())!;
    const { tools } = given;
    const runs = Object.values(tools).map((tool) => !!tool.execute);
    expect(runs).toEqual([true, false, true]);
    const [, save, wipe] = Object.keys(tools);
    const { signal } = new AbortController();
    expect(await given.run(id, save!, { q: 'x' }, signal)).toBe('done');
    await expect(given.run(id, wipe!, {}, signal)).rejects.toMatchObject({
      outcome: 'blocked',
    });
    expect(fake.calls).toEqual([{ name: 'pages/save', args: { q: 'x' } }]);
  });

  it.each<[string, (conversationId: string) => Promise<unknown>]>([
    ['blocked', () => put('wipe', { rule: 'block' }).expect(200)],
    [
      'switched off in the conversation',
      (conversationId) =>
        prisma.conversationPluginOff.create({
          data: { conversationId, pluginId: id },
        }),
    ],
    [
      'disabled',
      () =>
        prisma.userPlugin.update({ where: { id }, data: { enabled: false } }),
    ],
    ['removed', () => prisma.userPlugin.delete({ where: { id } })],
    [
      'disconnected',
      () =>
        prisma.userPlugin.update({
          where: { id },
          data: { status: 'needs_auth' },
        }),
    ],
  ])('runs nothing of an app %s since the turn began', async (_, change) => {
    const conversation = await prisma.conversation.create({
      data: {
        id: randomUUID(),
        userId: userA,
        title: 't',
        titleSearch: 't',
        lastMessageAt: new Date(),
      },
    });
    await put('wipe', { rule: 'auto' }).expect(200);
    const given = (await turn(conversation.id))!;
    const wipe = Object.keys(given.tools)[2]!;
    await change(conversation.id);
    await expect(
      given.run(id, wipe, {}, new AbortController().signal),
    ).rejects.toMatchObject({ name: '' });
    await expect(executed(given.tools, wipe)).rejects.toMatchObject({
      name: '',
    });
    expect(fake.calls).toEqual([]);
  });
  it.each<[string, () => Promise<unknown>]>([
    [
      'the tool changed',
      () =>
        refresh(
          ...TOOLS.map(({ name }) => fakeTool(name, { description: 'new' })),
        ),
    ],
    ['the user wants to be asked', () => put('wipe', { rule: 'ask' })],
  ])('asks again within the turn once %s', async (_, change) => {
    await put('wipe', { rule: 'auto' }).expect(200);
    const given = (await turn())!;
    const wipe = Object.keys(given.tools)[2]!;
    expect(await executed(given.tools, wipe)).toBe('done');
    await change();
    await expect(executed(given.tools, wipe)).rejects.toThrow('approval');
    expect(fake.calls).toHaveLength(1);
    // What the user approves runs.
    const { signal } = new AbortController();
    expect(await given.run(id, wipe, {}, signal)).toBe('done');
  });
});
