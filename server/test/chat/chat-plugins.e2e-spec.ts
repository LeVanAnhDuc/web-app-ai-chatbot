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
import { simulateReadableStream } from 'ai';
import type { DynamicToolUIPart, UIMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { McpClientService } from '../../src/modules/plugins/mcp-client.service.js';
import type { PluginPackage } from '../../src/modules/plugins/package-loader.js';
import { PackagesService } from '../../src/modules/plugins/packages.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { startFakeMcp } from '../utils/fake-mcp.js';
import type { FakeTool } from '../utils/fake-mcp.js';
import { ownPrompt } from '../utils/prompt.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';
const OTHER_MODEL = 'nemotron-lightning';
const CHAT_ONLY = 'gemini-3-1-flash-lite';
const DAY = 24 * 60 * 60 * 1000;

type Chunk =
  Awaited<
    ReturnType<MockLanguageModelV4['doStream']>
  >['stream'] extends ReadableStream<infer C>
    ? C
    : never;

const finish = (unified: 'stop' | 'tool-calls'): Chunk => ({
  type: 'finish',
  finishReason: { unified, raw: undefined },
  usage: {
    inputTokens: {
      total: 10,
      noCache: 10,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: { total: 5, text: 5, reasoning: undefined },
  },
});
const conclude = (text: string): Chunk[] => [
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: text },
  { type: 'text-end', id: 't1' },
  finish('stop'),
];
const useTool = (toolName = 'alpha__search', q = 'cam'): Chunk[] => [
  {
    type: 'tool-call',
    toolCallId: 'c1',
    toolName,
    input: JSON.stringify({ q }),
  },
  finish('tool-calls'),
];

/** The answer of each model call in turn; the last one again after that. */
function stepModel(...answers: Chunk[][]) {
  let at = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: answers[Math.min(at++, answers.length - 1)]!,
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });
}

const fakeTool = (name: string, run: FakeTool['run'] = () => 'ok') => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
  run,
});

const pkg = (
  id: string,
  url: string,
  tools: string[] = ['search'],
): PluginPackage => ({
  id,
  name: id.toUpperCase(),
  description: id,
  about: id,
  url,
  auth: 'none',
  authOrigins: [],
  skills: [],
  tools: tools.map((name) => ({ name, label: `Nhãn ${name}`, access: 'read' })),
});

describe.skipIf(!hasDb)('apps in a conversation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let packages: PackagesService;
  let fake: Awaited<ReturnType<typeof startFakeMcp>>;
  let deadUrl: string;
  let cookieA: string;
  let cookieB: string;
  let userA: string;
  let userB: string;
  let conv: string;

  const useModel = (model = stepModel(conclude('Xong.'))) => {
    app.get(ModelCatalog).overrideForTests({ [MODEL]: model });
    return model;
  };
  const question = (text = 'Hỏi') => ({
    id: randomUUID(),
    role: 'user',
    parts: [{ type: 'text', text }],
  });
  const post = (path: string, body: object) =>
    request(app.getHttpServer())
      .post(`/api${path}`)
      .set('Cookie', cookieA)
      .send(body);
  /** The first message of a conversation. */
  const ask = (over: Record<string, unknown> = {}) =>
    post('/chat', {
      conversationId: conv,
      isNew: true,
      modelId: MODEL,
      trigger: 'submit-message',
      message: question(),
      ...over,
    });
  const next = (over: Record<string, unknown> = {}) =>
    ask({ isNew: false, ...over });
  const compare = (over: Record<string, unknown> = {}) =>
    post('/chat/compare', {
      conversationId: conv,
      isNew: true,
      modelIds: [MODEL, OTHER_MODEL],
      message: question(),
      ...over,
    });
  const read = async () =>
    (
      await request(app.getHttpServer())
        .get(`/api/conversations/${conv}`)
        .set('Cookie', cookieA)
        .expect(200)
    ).body as { messages: UIMessage[]; pluginsOff: string[] };
  const put = (
    pluginId: string,
    body: object = { enabled: false },
    { cookie = cookieA, id = conv } = {},
  ) =>
    request(app.getHttpServer())
      .put(`/api/conversations/${id}/plugins/${pluginId}`)
      .set('Cookie', cookie)
      .send(body);
  /** A row as an install leaves it, past the rate limit of the route. */
  const seed = async (
    catalogId: string,
    over: { userId?: string; enabled?: boolean; toolsAt?: Date } = {},
  ) => {
    const { tools, name } = packages.find(catalogId)!;
    const row = await prisma.userPlugin.create({
      data: {
        userId: userA,
        catalogId,
        name,
        tools: tools.map((t) => ({
          name: t.name,
          description: `does ${t.name}`,
          inputSchema: { type: 'object', properties: {} },
        })),
        toolsAt: new Date(),
        ...over,
      },
    });
    return row.id;
  };
  const toolNames = (model: MockLanguageModelV4, call = 0) =>
    model.doStreamCalls[call]!.tools?.map((t) => t.name);
  const answers = () =>
    prisma.message.findMany({
      where: { conversationId: conv, role: 'assistant' },
      orderBy: { seq: 'asc' },
    });
  const toolSteps = (parts: unknown) =>
    (parts as { type: string }[]).filter(
      (p): p is DynamicToolUIPart => p.type === 'dynamic-tool',
    );

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    packages = app.get(PackagesService);
    fake = await startFakeMcp();
    const dead = await startFakeMcp();
    deadUrl = dead.url;
    await dead.close();
    await resetDb(prisma);
    cookieA = await registerUser(app, 'apps-a@example.com');
    cookieB = await registerUser(app, 'apps-b@example.com');
    const idOf = async (email: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    userA = await idOf('apps-a@example.com');
    userB = await idOf('apps-b@example.com');
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.userPlugin.deleteMany();
    await prisma.usageDaily.deleteMany();
    fake.calls.length = 0;
    fake.setTools([fakeTool('search', () => 'quả quýt')]);
    packages.overrideForTests([pkg('alpha', fake.url), pkg('beta', fake.url)]);
    conv = randomUUID();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await fake.close();
    await app.close();
  });

  it('answers with a tool, shows the step again and sends it back with the next question', async () => {
    const id = await seed('alpha');
    const model = useModel(
      stepModel(useTool(), conclude('Xong.'), conclude('Tiếp.')),
    );
    await ask().expect(200);

    expect(fake.calls).toEqual([{ name: 'search', args: { q: 'cam' } }]);
    expect(toolNames(model)).toEqual(['alpha__search']);
    const [system] = model.doStreamCalls[0]!.prompt;
    expect(system).toMatchObject({ role: 'system' });
    expect(system!.content).toContain('connected apps: ALPHA.');

    const { messages } = await read();
    expect(toolSteps(messages[1]!.parts)).toEqual([
      {
        type: 'dynamic-tool',
        toolName: 'alpha__search',
        toolCallId: 'c1',
        toolMetadata: {
          pluginId: id,
          plugin: 'ALPHA',
          label: 'Nhãn search',
          access: 'read',
        },
        state: 'output-available',
        input: { q: 'cam' },
        output: 'quả quýt',
      },
    ]);

    await next().expect(200);
    const { prompt } = model.doStreamCalls[2]!;
    expect(prompt.map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
      'assistant',
      'user',
    ]);
    expect(JSON.stringify(prompt[3])).toContain('quả quýt');
  });

  it('gives a chat-only model neither the apps nor the calls made before', async () => {
    await seed('alpha');
    useModel(stepModel(useTool(), conclude('Xong.')));
    await ask().expect(200);
    const listTools = vi.spyOn(app.get(McpClientService), 'listTools');
    const plain = stepModel(conclude('Chào.'));
    app.get(ModelCatalog).overrideForTests({ [CHAT_ONLY]: plain });

    await next({ modelId: CHAT_ONLY }).expect(200);

    const [call] = plain.doStreamCalls;
    expect(call!.tools).toBeUndefined();
    expect(ownPrompt(call!.prompt).map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
    ]);
    expect(JSON.stringify(call!.prompt)).not.toMatch(/quả quýt|alpha__search/);
    expect(listTools).not.toHaveBeenCalled();
    expect(fake.calls).toHaveLength(1);
    expect((await answers()).at(-1)!.parts).toEqual([
      { type: 'text', text: 'Chào.' },
    ]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['there is no app', async () => undefined],
    ['the app is off', () => seed('alpha', { enabled: false })],
    [
      'the package is gone',
      async () => {
        await seed('alpha');
        packages.overrideForTests([]);
      },
    ],
    ['the app is of somebody else', () => seed('alpha', { userId: userB })],
  ])('sends the request of today when %s', async (_when, prepare) => {
    await prepare();
    const listTools = vi.spyOn(app.get(McpClientService), 'listTools');
    const model = useModel();
    await ask().expect(200);
    const [call] = model.doStreamCalls;
    expect(call!.tools).toBeUndefined();
    expect(ownPrompt(call!.prompt).map((m) => m.role)).toEqual(['user']);
    expect((await answers())[0]!.parts).toEqual([
      { type: 'text', text: 'Xong.' },
    ]);
    expect(listTools).not.toHaveBeenCalled();
    expect(fake.calls).toEqual([]);
  });

  describe('apps off in one conversation', () => {
    it('switches an app off and on again, there only', async () => {
      const id = await seed('alpha');
      const model = useModel();
      await ask().expect(200);
      expect((await read()).pluginsOff).toEqual([]);

      await put(id).expect(204);
      await put(id).expect(204); // the same again is fine
      expect((await read()).pluginsOff).toEqual([id]);
      // For a stored conversation the request has no say.
      await next({ pluginsOff: [] }).expect(200);
      expect(toolNames(model, 1)).toBeUndefined();

      const off = conv;
      conv = randomUUID();
      await ask().expect(200);
      expect(toolNames(model, 2)).toEqual(['alpha__search']);

      conv = off;
      await put(id, { enabled: true }).expect(204);
      await put(id, { enabled: true }).expect(204);
      expect((await read()).pluginsOff).toEqual([]);
      await next({ pluginsOff: [id] }).expect(200);
      expect(toolNames(model, 3)).toEqual(['alpha__search']);
    });

    it('stores pluginsOff of the first message for the next turns', async () => {
      const alpha = await seed('alpha');
      await seed('beta');
      const model = useModel();
      const message = question();
      // Twice the same id, in both spellings, is one app.
      await ask({
        message,
        pluginsOff: [alpha, alpha.toUpperCase()],
      }).expect(200);
      expect(toolNames(model)).toEqual(['beta__search']);
      expect((await read()).pluginsOff).toEqual([alpha]);
      await next().expect(200);
      expect(toolNames(model, 1)).toEqual(['beta__search']);
    });

    it('reads the stored apps when a first message is sent again', async () => {
      const id = await seed('alpha');
      const message = question();
      useModel(
        new MockLanguageModelV4({
          doStream: async () => {
            throw new Error('down');
          },
        }),
      );
      await ask({ message, pluginsOff: [id] }).expect(200);
      await prisma.message.deleteMany({ where: { role: 'assistant' } });
      const model = useModel();
      await ask({ message }).expect(200);
      expect(toolNames(model)).toBeUndefined();
      expect((await read()).pluginsOff).toEqual([id]);
    });

    it('stores them when a comparison creates the conversation, which has no tools', async () => {
      const alpha = await seed('alpha');
      await seed('beta');
      const model = stepModel(conclude('A.'));
      const other = stepModel(conclude('B.'));
      app
        .get(ModelCatalog)
        .overrideForTests({ [MODEL]: model, [OTHER_MODEL]: other });
      await compare({ pluginsOff: [alpha] }).expect(200);
      for (const m of [model, other]) {
        expect(m.doStreamCalls).toHaveLength(1);
        expect(toolNames(m)).toBeUndefined();
        expect(
          ownPrompt(m.doStreamCalls[0]!.prompt).map((p) => p.role),
        ).toEqual(['user']);
      }
      const { messages, pluginsOff } = await read();
      expect(pluginsOff).toEqual([alpha]);

      const { id, metadata } = messages[1]!;
      const pair = (metadata as { compare: { id: string } }).compare.id;
      await post(`/conversations/${conv}/compare/${pair}/pick`, {
        messageId: id,
      }).expect(200);
      await next().expect(200);
      expect(toolNames(model, 1)).toEqual(['beta__search']);
    });

    it("ignores ids that are not the user's in a first message", async () => {
      const mine = await seed('alpha');
      const theirs = await seed('alpha', { userId: userB });
      const model = useModel();
      await ask({ pluginsOff: [theirs, randomUUID()] }).expect(200);
      expect(toolNames(model)).toEqual(['alpha__search']);
      expect((await read()).pluginsOff).toEqual([]);
      expect(await prisma.conversationPluginOff.count()).toBe(0);
      expect(mine).not.toBe(theirs);
    });

    it.each([
      ['a malformed id', ['nope']],
      ['no list', 'nope'],
      ['21 ids', Array.from({ length: 21 }, () => randomUUID())],
    ])('400 for %s, and nothing is stored', async (_what, pluginsOff) => {
      useModel();
      for (const send of [ask, compare]) {
        const res = await send({ pluginsOff }).expect(400);
        expect(res.body).toEqual({
          code: 'VALIDATION_FAILED',
          fields: { pluginsOff: 'REQUIRED' },
        });
      }
      expect(await prisma.conversation.count()).toBe(0);
    });

    it('404 on PUT for what is not the user’s, 400 without enabled', async () => {
      const mine = await seed('alpha');
      const theirs = await seed('alpha', { userId: userB });
      useModel();
      await ask().expect(200);
      for (const enabled of [true, false]) {
        for (const res of [
          await put(theirs, { enabled }),
          await put(randomUUID(), { enabled }),
          await put('nope', { enabled }),
          await put(mine, { enabled }, { id: randomUUID() }),
          await put(mine, { enabled }, { id: 'nope' }),
          // B's own app, in a conversation of A.
          await put(theirs, { enabled }, { cookie: cookieB }),
        ]) {
          expect(res.status).toBe(404);
          expect(res.body).toEqual({ code: 'NOT_FOUND' });
        }
      }
      for (const body of [{}, { enabled: 'no' }]) {
        const res = await put(mine, body).expect(400);
        expect(res.body.fields).toEqual({ enabled: 'REQUIRED' });
      }
      expect(await prisma.conversationPluginOff.count()).toBe(0);
      await request(app.getHttpServer())
        .put(`/api/conversations/${conv}/plugins/${mine}`)
        .send({ enabled: false })
        .expect(401);
    });
  });

  it('400 PLUGIN_TOO_MANY_TOOLS before anything is stored, edited or deleted', async () => {
    const names = Array.from({ length: 40 }, (_, i) => `t${i}`);
    packages.overrideForTests([
      pkg('alpha', fake.url, names),
      pkg('beta', fake.url, names),
    ]);
    const alpha = await seed('alpha');
    await seed('beta');
    const model = useModel();

    const refused = await ask().expect(400);
    expect(refused.body).toEqual({ code: 'PLUGIN_TOO_MANY_TOOLS' });
    expect(await prisma.conversation.count()).toBe(0);

    // With one of them off from the start it fits.
    const message = question();
    await ask({ message, pluginsOff: [alpha] }).expect(200);
    expect(toolNames(model)).toHaveLength(40);

    await put(alpha, { enabled: true }).expect(204);
    const before = await prisma.message.findMany();
    const [answer] = await answers();
    for (const over of [
      {},
      { replaceFrom: message.id, removes: [answer!.id] },
      { trigger: 'regenerate-message', message: undefined },
    ]) {
      const res = await next(over).expect(400);
      expect(res.body).toEqual({ code: 'PLUGIN_TOO_MANY_TOOLS' });
    }
    expect(await prisma.message.findMany()).toEqual(before);
    expect(model.doStreamCalls).toHaveLength(1);
    // A comparison has no tools, so none are too many.
    conv = randomUUID();
    app.get(ModelCatalog).overrideForTests({
      [MODEL]: stepModel(conclude('A.')),
      [OTHER_MODEL]: stepModel(conclude('B.')),
    });
    await compare().expect(200);
  });

  it('opens and goes on after the app was removed', async () => {
    const id = await seed('alpha');
    useModel(stepModel(useTool(), conclude('Xong.')));
    await ask().expect(200);
    await request(app.getHttpServer())
      .delete(`/api/plugins/${id}`)
      .set('Cookie', cookieA)
      .expect(204);
    expect(toolSteps((await read()).messages[1]!.parts)).toHaveLength(1);
    const model = useModel();
    await next().expect(200);
    expect(toolNames(model)).toBeUndefined();
    expect(await answers()).toHaveLength(2);
  });

  it('finishes the answer when the app is down, and counts one turn', async () => {
    packages.overrideForTests([pkg('alpha', deadUrl)]);
    await seed('alpha');
    const model = useModel(stepModel(useTool(), conclude('Không được.')));
    await ask().expect(200);
    const [row] = await answers();
    expect(row!.status).toBe('complete');
    const errorText = 'the app could not be reached';
    expect(toolSteps(row!.parts)).toMatchObject([
      { state: 'output-error', errorText },
    ]);
    // The model is told the very same.
    expect(model.doStreamCalls[1]!.prompt.at(-1)).toMatchObject({
      role: 'tool',
      content: [{ output: { type: 'error-text', value: errorText } }],
    });
    expect(await prisma.usageDaily.findMany()).toMatchObject([{ turns: 1 }]);
  });

  it('runs no write on its own: the answer waits', async () => {
    const alpha = pkg('alpha', fake.url);
    packages.overrideForTests([
      { ...alpha, tools: alpha.tools.map((t) => ({ ...t, access: 'write' })) },
    ]);
    await seed('alpha');
    const model = useModel(stepModel(useTool()));
    await ask().expect(200);
    expect(toolNames(model)).toEqual(['alpha__search']);
    expect(fake.calls).toEqual([]);
    const [row] = await answers();
    expect(row!.status).toBe('waiting');
    expect(toolSteps(row!.parts)).toMatchObject([
      {
        toolMetadata: { access: 'write', outcome: 'waiting' },
        state: 'input-available',
      },
    ]);
    useModel();
    await next().expect(200);
    expect(await answers()).toHaveLength(2);
  });

  it('tells the model that an app needs a login, without asking the app', async () => {
    const id = await seed('alpha');
    await prisma.userPlugin.update({
      where: { id },
      data: { status: 'needs_auth' },
    });
    const model = useModel(
      stepModel(useTool('alpha__connect'), conclude('Hãy kết nối lại.')),
    );
    await ask().expect(200);
    expect(toolNames(model)).toEqual(['alpha__connect']);
    expect(JSON.stringify(model.doStreamCalls[1]!.prompt.at(-1))).toContain(
      'the user has to log in to the app again',
    );
    expect(fake.calls).toEqual([]);
    expect((await answers())[0]!.status).toBe('complete');
  });

  it('regenerates an answer that used a tool', async () => {
    await seed('alpha');
    useModel(stepModel(useTool(), conclude('cũ')));
    await ask().expect(200);
    const [old] = await answers();
    useModel(stepModel(useTool(), conclude('mới')));
    await next({
      trigger: 'regenerate-message',
      message: undefined,
      answerId: old!.id,
      answerVersion: '1',
    }).expect(200);
    const rows = await answers();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toBe(old!.id);
    expect(rows[0]!.searchText).toBe('moi');
    expect(fake.calls).toHaveLength(2);
  });

  it('logs nothing of the arguments, the result or the error of the app', async () => {
    const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map(
      (level) => vi.spyOn(Logger.prototype, level),
    );
    await seed('alpha');
    for (const run of [
      () => 'SECRET-RESULT',
      () => ({ isError: true as const, text: 'SECRET-ERROR' }),
    ]) {
      fake.setTools([fakeTool('search', run)]);
      useModel(
        stepModel(useTool('alpha__search', 'SECRET-ARG'), conclude('x')),
      );
      await ask().expect(200);
      conv = randomUUID();
    }
    const logged = JSON.stringify(spies.map((spy) => spy.mock.calls));
    expect(logged).not.toContain('SECRET');
    expect(logged).toContain('Tool search of alpha failed: APP_ERROR');
  });

  describe('definitions older than 24 hours', () => {
    const old = () => new Date(Date.now() - DAY - 60_000);
    const stored = (id: string) =>
      prisma.userPlugin.findUniqueOrThrow({ where: { id } });

    it('refreshes them once in the background of a turn', async () => {
      const id = await seed('alpha', { toolsAt: old() });
      fake.setTools([
        { ...fakeTool('search'), description: 'new words' },
        fakeTool('wipe'),
      ]);
      const mcp = app.get(McpClientService);
      const listTools = mcp.listTools.bind(mcp);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const spy = vi.spyOn(mcp, 'listTools').mockImplementation(async (url) => {
        await held;
        return listTools(url);
      });
      const model = useModel();
      // Neither answer waits for the app.
      await ask().expect(200);
      await next().expect(200);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(model.doStreamCalls[1]!.tools).toMatchObject([
        { description: 'does search' },
      ]);
      release();
      await vi.waitFor(async () =>
        expect((await stored(id)).tools).toMatchObject([
          { name: 'search', description: 'new words' },
        ]),
      );
      await next().expect(200);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(model.doStreamCalls[2]!.tools).toMatchObject([
        { description: 'new words' },
      ]);
    });

    it.each([
      ['UNREACHABLE', () => packages.overrideForTests([pkg('alpha', deadUrl)])],
      ['NO_TOOLS', () => fake.setTools([fakeTool('wipe')])],
      [
        'TOOLS_TOO_LARGE',
        () =>
          fake.setTools([
            {
              ...fakeTool('search'),
              inputSchema: { type: 'object', title: 'x'.repeat(16_000) },
            },
          ]),
      ],
    ])('keeps the old ones and logs %s when that fails', async (code, fail) => {
      const id = await seed('alpha', { toolsAt: old() });
      const before = await stored(id);
      fail();
      const warn = vi.spyOn(Logger.prototype, 'warn');
      useModel();
      await ask().expect(200);
      await vi.waitFor(() =>
        expect(warn.mock.calls).toEqual([[`Refresh of alpha failed: ${code}`]]),
      );
      expect(await stored(id)).toEqual(before);
    });
  });
});
