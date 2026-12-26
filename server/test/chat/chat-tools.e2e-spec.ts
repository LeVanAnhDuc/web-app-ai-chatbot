import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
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
import type { INestApplication } from '@nestjs/common';
import {
  dynamicTool,
  jsonSchema,
  readUIMessageStream,
  simulateReadableStream,
} from 'ai';
import type { ToolSet, UIMessage, UIMessageChunk } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { ChatService } from '../../src/modules/chat/chat.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { ownPrompt } from '../utils/prompt.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';
const INFO = {
  pluginId: 'p1',
  plugin: 'Wiki',
  label: 'Đọc trang',
  access: 'read',
};
const SIGNATURE = 'THOUGHT-SIGNATURE';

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
const say = (text: string): Chunk[] => [
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: text },
  { type: 'text-end', id: 't1' },
];
const useTool = (text: string): Chunk[] => [
  ...say(text),
  {
    type: 'tool-call',
    toolCallId: 'c1',
    toolName: 'look',
    input: '{"q":"cam"}',
    providerMetadata: { google: { thoughtSignature: SIGNATURE } },
  },
  finish('tool-calls'),
];
const conclude = (text: string): Chunk[] => [...say(text), finish('stop')];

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

describe.skipIf(!hasDb)('answers with tool steps (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookie: string;
  let port: number;
  let conv: string;

  const useModel = (model: MockLanguageModelV4) => {
    app.get(ModelCatalog).overrideForTests({ [MODEL]: model });
    return model;
  };

  /** Gives every turn one tool, the way the plugins will. */
  const offerTool = (execute: () => unknown, access = 'read') => {
    const tools: ToolSet = {
      look: dynamicTool({
        description: 'Looks things up',
        inputSchema: jsonSchema({ type: 'object' }),
        metadata: { ...INFO, access },
        execute: async () => execute(),
      }),
    };
    const chat = app.get(ChatService);
    const runTurn = chat.runTurn.bind(chat);
    vi.spyOn(chat, 'runTurn').mockImplementation((user, body, chars, answer) =>
      runTurn(user, body, chars, (turn) => {
        const withTools = { ...turn, tools };
        return answer(withTools);
      }),
    );
  };

  const body = (text = 'Hỏi', over: Record<string, unknown> = {}) => ({
    conversationId: conv,
    isNew: true,
    modelId: MODEL,
    trigger: 'submit-message',
    message: {
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text }],
    },
    ...over,
  });
  const send = (text?: string, over?: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send(body(text, over))
      .expect(200);
  const get = (path: string) =>
    request(app.getHttpServer())
      .get(`/api${path}`)
      .set('Cookie', cookie)
      .expect(200);
  const answers = () =>
    prisma.message.findMany({
      where: { conversationId: conv, role: 'assistant' },
      orderBy: { seq: 'asc' },
    });

  /** The message a client builds from the stream. */
  const liveMessage = async (sse: string) => {
    const chunks = sse
      .split('\n')
      .filter((l) => l.startsWith('data: {'))
      .map((l) => JSON.parse(l.slice(6)) as UIMessageChunk);
    let message: UIMessage | undefined;
    for await (const m of readUIMessageStream({
      stream: simulateReadableStream({
        chunks,
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    })) {
      message = m;
    }
    return message!;
  };
  const toolsOf = (message: UIMessage) =>
    JSON.parse(
      JSON.stringify(message.parts.filter((p) => p.type === 'dynamic-tool')),
    ) as unknown[];

  beforeAll(async () => {
    app = await createTestApp({ GEMINI_API_KEY: 'fake-gemini-key-for-tests' });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookie = await registerUser(app, 'tools@example.com');
    const server = app.getHttpServer() as http.Server;
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.usageDaily.deleteMany();
    await prisma.providerUsageDaily.deleteMany();
    conv = randomUUID();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await app.close();
  });

  it('stores the steps and shows them again without the data of the provider', async () => {
    offerTool(() => 'quả quýt');
    useModel(stepModel(useTool('Để xem.'), conclude('Xong rồi.')));
    const live = await send();
    expect(live.text).not.toContain(SIGNATURE);

    const [row] = await answers();
    expect(row!.parts).toEqual([
      { type: 'step-start' },
      { type: 'text', text: 'Để xem.' },
      {
        type: 'dynamic-tool',
        toolName: 'look',
        toolCallId: 'c1',
        toolMetadata: INFO,
        state: 'output-available',
        input: { q: 'cam' },
        output: 'quả quýt',
        callProviderMetadata: { google: { thoughtSignature: SIGNATURE } },
      },
      { type: 'step-start' },
      { type: 'text', text: 'Xong rồi.' },
    ]);
    // Only what the AI wrote can be searched.
    expect(row!.searchText).toBe('de xem.\n\nxong roi.');

    const message = await liveMessage(live.text);
    for (const path of ['', '/messages', `?around=${row!.id}`]) {
      const res = await get(`/conversations/${conv}${path}`);
      expect(res.text).not.toContain(SIGNATURE);
      const { messages } = res.body as { messages: UIMessage[] };
      expect(messages[1]!.parts).toHaveLength(5);
      // Live or loaded, the client shows the same.
      expect(toolsOf(messages[1]!)).toEqual(toolsOf(message));
    }
  });

  it('counts one turn and every model call', async () => {
    offerTool(() => 'found');
    useModel(stepModel(useTool('a'), conclude('b')));
    await send();
    expect(await prisma.usageDaily.findMany()).toMatchObject([
      { inputTokens: 20n, outputTokens: 10n, turns: 1 },
    ]);
    expect(await prisma.providerUsageDaily.findMany()).toMatchObject([
      { requests: 2, tokens: 30n },
    ]);
  });

  it('shows and stores the text the model was given for a failed tool', async () => {
    offerTool(() => {
      throw new Error('the app could not be reached');
    });
    useModel(stepModel(useTool('a'), conclude('b')));
    const live = await send();
    const [row] = await answers();
    expect(row!.status).toBe('complete');
    const errorText = 'Error: the app could not be reached';
    expect(toolsOf(row as unknown as UIMessage)).toMatchObject([{ errorText }]);
    expect(toolsOf(await liveMessage(live.text))).toMatchObject([
      { state: 'output-error', errorText },
    ]);
  });

  it('gives the steps back to the model with the next question, results cut', async () => {
    offerTool(() => 'r'.repeat(10_000));
    useModel(stepModel(useTool('a'), conclude('b')));
    await send();
    vi.restoreAllMocks();
    // No tools any more: the conversation still goes on.
    const model = useModel(stepModel(conclude('c')));
    await send('Tiếp', { isNew: false });
    const { tools } = model.doStreamCalls[0]!;
    const prompt = ownPrompt(model.doStreamCalls[0]!.prompt);
    expect(tools).toBeUndefined();
    expect(prompt.map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
      'user',
    ]);
    expect(JSON.stringify(prompt[1])).toContain(SIGNATURE);
    const sent = JSON.stringify(prompt[2]);
    expect(sent.length).toBeGreaterThan(1_900);
    expect(sent.length).toBeLessThan(2_500);
    expect((await answers())[1]!.parts).toEqual([{ type: 'text', text: 'c' }]);
  });

  /** Offers a tool that never ends; sends `sent` and leaves once it runs. */
  const leaveDuringTool = async (sent: object) => {
    let running!: () => void;
    const started = new Promise<void>((r) => (running = r));
    offerTool(() => {
      running();
      return new Promise(() => undefined);
    });
    const req = http.request({
      port,
      method: 'POST',
      path: '/api/chat',
      headers: { cookie, 'content-type': 'application/json' },
    });
    req.on('error', () => undefined);
    req.on('response', (res) => res.on('error', () => undefined).resume());
    req.end(JSON.stringify(sent));
    await started;
    req.destroy();
  };
  const withoutText = (chunks: Chunk[]) =>
    chunks.filter((c) => !c.type.startsWith('text-'));
  const regenerate = (answerId?: string, answerVersion?: string) =>
    body('', {
      answerId,
      answerVersion,
      isNew: false,
      trigger: 'regenerate-message',
      message: undefined,
    });

  it('keeps an answer that was stopped while its tool ran', async () => {
    const model = useModel(
      stepModel(withoutText(useTool('a')), conclude('tiếp')),
    );
    await leaveDuringTool(body());
    await vi.waitFor(async () => expect(await answers()).toHaveLength(1), {
      timeout: 3000,
      interval: 25,
    });
    const [row] = await answers();
    expect(row).toMatchObject({ status: 'stopped', searchText: '' });
    expect(toolsOf(row as unknown as UIMessage)).toMatchObject([
      { state: 'output-error', errorText: 'Stopped before it finished.' },
    ]);
    expect(model.doStreamCalls).toHaveLength(1);

    await vi.waitFor(async () => {
      await send('Tiếp', { isNew: false });
    });
    expect(
      ownPrompt(model.doStreamCalls[1]!.prompt).map((m) => m.role),
    ).toEqual(['user', 'assistant', 'tool', 'user']);
  });

  it('regenerates into an answer with steps', async () => {
    useModel(stepModel(conclude('cũ')));
    await send();
    const [old] = await answers();
    offerTool(() => 'found');
    useModel(stepModel(useTool('a'), conclude('mới')));
    await request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send(regenerate())
      .expect(200);
    const rows = await answers();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toBe(old!.id);
    expect(rows[0]!.searchText).toBe('a\n\nmoi');
    expect(toolsOf(rows[0] as unknown as UIMessage)).toHaveLength(1);
  });

  it('takes the old answer away with the first write of a new one, however that ends', async () => {
    useModel(stepModel(conclude('cũ')));
    await send();
    const [old] = await answers();
    let during: { id: string }[] = [];
    offerTool(async () => {
      during = await answers();
      return 'done';
    }, 'write');
    // No text, and then the model fails.
    useModel(
      stepModel(withoutText(useTool('a')), [
        { type: 'error', error: new Error('down') },
      ]),
    );
    await request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send(regenerate(old!.id))
      .expect(200);
    expect(during).toHaveLength(1);
    expect(during[0]!.id).not.toBe(old!.id);
    const rows = await answers();
    expect(rows).toMatchObject([{ id: during[0]!.id, status: 'error' }]);
    expect(toolsOf(rows[0] as unknown as UIMessage)).toMatchObject([
      { state: 'output-available', output: 'done' },
    ]);
  });

  it('keeps the old answer when a new one is stopped before any text', async () => {
    offerTool(() => 'found');
    useModel(stepModel(useTool('a'), conclude('cũ')));
    await send();
    const before = await answers();
    vi.restoreAllMocks();
    useModel(stepModel(withoutText(useTool('a'))));
    await leaveDuringTool(regenerate(before[0]!.id, '1'));
    // Counting comes after storing: once counted, nothing more is written.
    await vi.waitFor(
      async () =>
        expect(await prisma.usageDaily.findMany()).toMatchObject([
          { turns: 2 },
        ]),
      { timeout: 3000, interval: 25 },
    );
    expect(await answers()).toEqual(before);
  });
});
