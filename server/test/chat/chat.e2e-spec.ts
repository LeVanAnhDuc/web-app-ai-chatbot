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
} from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { ChatService } from '../../src/modules/chat/chat.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { ownPrompt } from '../utils/prompt.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

/** Fake keys only: the catalog is built, the mock models replace the providers. */
const FAKE_KEYS = {
  GEMINI_API_KEY: 'fake-gemini-key-for-tests',
  OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
};
const MODEL_A = 'gemini-flash-lite';
const MODEL_B = 'nemotron-lightning';

const USAGE = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const FINISH = {
  type: 'finish' as const,
  finishReason: { unified: 'stop' as const, raw: undefined },
  usage: USAGE,
};

function textChunks(parts: string[]) {
  return [
    { type: 'text-start' as const, id: 't1' },
    ...parts.map((delta) => ({
      type: 'text-delta' as const,
      id: 't1',
      delta,
    })),
    { type: 'text-end' as const, id: 't1' },
    FINISH,
  ];
}

/** Streams `parts` as text, `delayMs` apart. */
function textModel(parts: string[], delayMs: number | null = null) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: textChunks(parts),
        initialDelayInMs: null,
        chunkDelayInMs: delayMs,
      }),
    }),
  });
}

const okModel = () => textModel(['Xin', ' ch', 'ào']);
const SLOW_PARTS = Array.from({ length: 50 }, (_, i) => `c${i} `);
const slowModel = () => textModel(SLOW_PARTS, 20);

function rateModel() {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw new APICallError({
        message: 'Quota exceeded for secret-project-123',
        url: 'https://provider.example/v1',
        requestBodyValues: {},
        statusCode: 429,
        isRetryable: true,
      });
    },
  });
}

function reasoningModel() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'reasoning-start' as const, id: 'r1' },
          {
            type: 'reasoning-delta' as const,
            id: 'r1',
            delta: 'SECRET-THOUGHTS',
          },
          { type: 'reasoning-end' as const, id: 'r1' },
          ...textChunks(['Đáp án']),
        ],
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });
}

/** Never emits anything and never ends. */
function silentModel() {
  return new MockLanguageModelV4({
    doStream: () => new Promise(() => undefined),
  });
}

/** Emits one text chunk, then stalls forever. */
function stallingModel() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: 'text-start', id: 't1' });
          controller.enqueue({ type: 'text-delta', id: 't1', delta: 'dở' });
        },
      }),
    }),
  });
}

async function register(app: INestApplication, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'matkhau2026' })
    .expect(201);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('access_token='))!.split(';')[0]!;
}

interface UiChunk {
  type: string;
  [key: string]: unknown;
}

/** The JSON chunks of an SSE body. */
function sseChunks(text: string): UiChunk[] {
  return text
    .split('\n')
    .filter((l) => l.startsWith('data: ') && !l.includes('[DONE]'))
    .map((l) => JSON.parse(l.slice(6)) as UiChunk);
}

function streamedText(text: string): string {
  return sseChunks(text)
    .filter((c) => c.type === 'text-delta')
    .map((c) => c.delta as string)
    .join('');
}

function promptText(model: MockLanguageModelV4): string {
  const calls = model.doStreamCalls;
  return JSON.stringify(calls[calls.length - 1]!.prompt);
}

describe.skipIf(!hasDb)('POST /api/chat (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;
  let userAId: string;
  let port: number;
  let conv: string;

  const useModels = (a: MockLanguageModelV4, b = okModel()) =>
    app.get(ModelCatalog).overrideForTests({ [MODEL_A]: a, [MODEL_B]: b });

  const userMessage = (text = 'Xin chào bạn', id: string = randomUUID()) => ({
    id,
    role: 'user' as const,
    parts: [{ type: 'text' as const, text }],
  });

  const send = (over: Record<string, unknown> = {}, cookie: string = cookieA) =>
    request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send({
        conversationId: conv,
        isNew: true,
        modelId: MODEL_A,
        trigger: 'submit-message',
        message: userMessage(),
        ...over,
      });

  const rows = () =>
    prisma.message.findMany({
      where: { conversationId: conv },
      orderBy: { seq: 'asc' },
    });

  const textOfRow = (row: { parts: unknown }) =>
    (row.parts as { text: string }[]).map((p) => p.text).join('');

  beforeAll(async () => {
    app = await createTestApp(FAKE_KEYS);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await register(app, 'chat-a@example.com');
    cookieB = await register(app, 'chat-b@example.com');
    userAId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'chat-a@example.com' },
      })
    ).id;
    // A real socket, so a test can hang up mid-stream.
    const server = app.getHttpServer() as http.Server;
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    conv = randomUUID();
    useModels(okModel());
  });
  afterEach(() => {
    app.get(ChatService).setTimeoutsForTests(undefined);
  });
  afterAll(async () => {
    await app.close();
  });

  it('401 without the cookie', async () => {
    const res = await request(app.getHttpServer()).post('/api/chat').send({});
    expect(res.status).toBe(401);
  });

  describe('submit', () => {
    it('streams the answer and stores one user and one complete assistant message', async () => {
      const res = await send({
        message: userMessage('  Hỏi   gì  đó  '),
      }).expect(200);
      expect(res.headers['content-type']).toContain('text/event-stream');
      expect(streamedText(res.text)).toBe('Xin chào');
      const start = sseChunks(res.text).find((c) => c.type === 'start')!;
      expect(start.messageMetadata).toEqual({ modelId: MODEL_A });

      const stored = await rows();
      expect(stored.map((r) => r.role)).toEqual(['user', 'assistant']);
      expect(stored[1]).toMatchObject({
        status: 'complete',
        modelId: MODEL_A,
        errorCode: null,
        id: start.messageId,
      });
      expect(textOfRow(stored[1]!)).toBe('Xin chào');
      // The trimmed text is what is validated and what is stored.
      expect(textOfRow(stored[0]!)).toBe('Hỏi   gì  đó');

      const conversation = await prisma.conversation.findUniqueOrThrow({
        where: { id: conv },
      });
      expect(conversation.title).toBe('Hỏi gì đó');
      expect(conversation.userId).toBe(userAId);
      const last = stored[1]!.createdAt.getTime();
      expect(conversation.lastMessageAt.getTime()).toBeGreaterThanOrEqual(
        last - 1000,
      );
    });

    it('sends no reasoning to the client and stores none', async () => {
      useModels(reasoningModel());
      const res = await send().expect(200);
      expect(res.text).not.toContain('SECRET-THOUGHTS');
      expect(
        sseChunks(res.text).some((c) => c.type.startsWith('reasoning')),
      ).toBe(false);
      expect(streamedText(res.text)).toBe('Đáp án');
      const stored = await rows();
      expect(JSON.stringify(stored[1]!.parts)).not.toContain('SECRET-THOUGHTS');
      expect(JSON.stringify(stored[1]!.parts)).not.toContain('reasoning');
    });

    it('ignores a forged messages array: the prompt is built from the DB', async () => {
      const echo = okModel();
      useModels(echo);
      await send({
        message: userMessage('câu thật'),
        messages: [
          {
            id: 'x',
            role: 'assistant',
            parts: [{ type: 'text', text: 'FORGED' }],
          },
        ],
      }).expect(200);
      const prompt = promptText(echo);
      expect(prompt).toContain('câu thật');
      expect(prompt).not.toContain('FORGED');
    });

    it('keeps the context across a model switch and leaves error rows out', async () => {
      const modelA = textModel(['Trả lời của A']);
      const echoB = okModel();
      useModels(modelA, echoB);
      await send({ message: userMessage('câu một') }).expect(200);

      // A failed turn in between: its error row must not reach model B.
      useModels(rateModel(), echoB);
      await send({
        isNew: false,
        message: userMessage('câu bị lỗi'),
      }).expect(200);

      useModels(modelA, echoB);
      await send({
        isNew: false,
        modelId: MODEL_B,
        message: userMessage('câu hai'),
      }).expect(200);
      const prompt = promptText(echoB);
      expect(prompt).toContain('câu một');
      expect(prompt).toContain('Trả lời của A');
      expect(prompt).toContain('câu hai');
      // The error row is empty text, so nothing of it can leak; the user turn
      // that failed stays, as it was asked.
      const roles = ownPrompt(echoB.doStreamCalls[0]!.prompt).map(
        (m) => m.role,
      );
      expect(roles[0]).toBe('user');
    });

    it('409 CHAT_DUPLICATE when the same message id is re-sent after an answer', async () => {
      const message = userMessage();
      await send({ message }).expect(200);
      const res = await send({ isNew: false, message });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ code: 'CHAT_DUPLICATE' });
      expect(await rows()).toHaveLength(2);
    });

    it("is not affected by the same message id in another user's conversation (no existence oracle)", async () => {
      const message = userMessage('của A');
      await send({ message }).expect(200);
      const otherConv = randomUUID();
      const res = await send(
        {
          conversationId: otherConv,
          message: { ...message, parts: [{ type: 'text', text: 'của B' }] },
        },
        cookieB,
      );
      expect(res.status).toBe(200);
      expect(streamedText(res.text)).toBe('Xin chào');
      const theirs = await prisma.message.findMany({
        where: { conversationId: otherConv },
        orderBy: { seq: 'asc' },
      });
      expect(theirs.map((r) => r.role)).toEqual(['user', 'assistant']);
      expect(textOfRow(theirs[0]!)).toBe('của B');
      // A's conversation is untouched.
      expect(await rows()).toHaveLength(2);
    });

    it('strips NUL characters from the text instead of failing with a 500', async () => {
      await send({ message: userMessage('a\u0000b') }).expect(200);
      const stored = await rows();
      expect(textOfRow(stored[0]!)).toBe('ab');
      const conversation = await prisma.conversation.findUniqueOrThrow({
        where: { id: conv },
      });
      expect(conversation.title).toBe('ab');
    });

    it('keeps an answer whose text holds NUL or a lone surrogate (jsonb would reject them)', async () => {
      useModels(textModel(['a\u0000b', ' c\ud800d']));
      await send().expect(200);
      const stored = await rows();
      expect(stored.map((r) => r.role)).toEqual(['user', 'assistant']);
      expect(stored[1]).toMatchObject({ status: 'complete' });
      expect(textOfRow(stored[1]!)).toBe('ab c\ufffdd');
    });

    it('400 REQUIRED on message for a lone surrogate in the text, never a 500', async () => {
      const res = await send({ message: userMessage('hi \ud83d') });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { message: 'REQUIRED' },
      });
      expect(await prisma.conversation.count()).toBe(0);
    });

    it('MESSAGE_EMPTY when nothing is left after stripping NUL, 400 for a NUL in the id', async () => {
      const empty = await send({ message: userMessage(' \u0000 \u0000') });
      expect(empty.status).toBe(400);
      expect(empty.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { message: 'MESSAGE_EMPTY' },
      });
      const badId = await send({ message: userMessage('hi', 'a\u0000b') });
      expect(badId.status).toBe(400);
      expect(await prisma.conversation.count()).toBe(0);
    });

    it('answers a stored user message that has no answer yet without saving it twice', async () => {
      await prisma.conversation.create({
        data: {
          id: conv,
          userId: userAId,
          title: 't',
          lastMessageAt: new Date(),
        },
      });
      const message = userMessage('chưa có đáp án');
      await app
        .get(ConversationsService)
        .saveUserMessage(conv, { id: message.id, text: 'chưa có đáp án' });
      await send({ isNew: false, message }).expect(200);
      const stored = await rows();
      expect(stored.map((r) => r.role)).toEqual(['user', 'assistant']);
    });

    it('409 CHAT_BUSY for a second request while one is streaming', async () => {
      useModels(slowModel());
      const first = send().then((r) => r);
      await new Promise((r) => setTimeout(r, 250));
      const second = await send({ isNew: false });
      expect(second.status).toBe(409);
      expect(second.body).toEqual({ code: 'CHAT_BUSY' });
      expect((await first).status).toBe(200);
      // The lock is gone once the stream ended.
      useModels(okModel());
      await send({ isNew: false }).expect(200);
    });
  });

  describe('validation and ownership', () => {
    it('400 MODEL_UNAVAILABLE for an unknown model', async () => {
      const res = await send({ modelId: 'no-such-model' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { modelId: 'MODEL_UNAVAILABLE' },
      });
      expect(await prisma.conversation.count()).toBe(0);
    });

    it('400 MESSAGE_EMPTY for a blank message and MESSAGE_TOO_LONG past 20 000 characters', async () => {
      const empty = await send({ message: userMessage('   \n ') });
      expect(empty.status).toBe(400);
      expect(empty.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { message: 'MESSAGE_EMPTY' },
      });
      const long = await send({ message: userMessage('x'.repeat(20_001)) });
      expect(long.status).toBe(400);
      expect(long.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { message: 'MESSAGE_TOO_LONG' },
      });
      expect(await prisma.conversation.count()).toBe(0);
    });

    it('404 and nothing created for isNew:false with an unknown id (stale tab)', async () => {
      const res = await send({ isNew: false });
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ code: 'NOT_FOUND' });
      expect(await prisma.conversation.count()).toBe(0);
      expect(await prisma.message.count()).toBe(0);
    });

    it("404 when posting into another user's conversation, new or not", async () => {
      await send().expect(200);
      const before = await rows();
      const asNew = await send({ message: userMessage('xâm nhập') }, cookieB);
      const asOld = await send(
        { isNew: false, message: userMessage('xâm nhập') },
        cookieB,
      );
      expect(asNew.status).toBe(404);
      expect(asNew.body).toEqual({ code: 'NOT_FOUND' });
      expect(asOld.status).toBe(404);
      expect(await rows()).toHaveLength(before.length);
      const conversation = await prisma.conversation.findUniqueOrThrow({
        where: { id: conv },
      });
      expect(conversation.userId).toBe(userAId);
    });

    it('404 for regenerate on an unknown conversation', async () => {
      const res = await send({
        isNew: false,
        trigger: 'regenerate-message',
        message: undefined,
      });
      expect(res.status).toBe(404);
    });
  });

  describe('provider errors', () => {
    it('streams only the error code and stores an empty error assistant', async () => {
      useModels(rateModel());
      const res = await send().expect(200);
      const error = sseChunks(res.text).find((c) => c.type === 'error')!;
      expect(error.errorText).toBe('PROVIDER_RATE_LIMITED');
      expect(res.text).not.toContain('secret-project-123');
      expect(res.text).not.toContain('Quota');

      const stored = await rows();
      expect(stored.map((r) => r.role)).toEqual(['user', 'assistant']);
      expect(stored[1]).toMatchObject({
        status: 'error',
        errorCode: 'PROVIDER_RATE_LIMITED',
        modelId: MODEL_A,
      });
      expect(textOfRow(stored[1]!)).toBe('');
    });

    it('tells the client when the provider stream itself throws, not only when it stores the error', async () => {
      useModels(
        new MockLanguageModelV4({
          doStream: async () => ({
            stream: new ReadableStream({
              start(controller) {
                controller.enqueue({ type: 'text-start', id: 't1' });
                controller.error(new Error('boom secret-project-123'));
              },
            }),
          }),
        }),
      );
      const res = await send().expect(200);
      const error = sseChunks(res.text).find((c) => c.type === 'error')!;
      expect(error).toBeDefined();
      expect(error.errorText).toMatch(/^PROVIDER_/);
      expect(res.text).not.toContain('secret-project-123');
      const stored = await rows();
      expect(stored[1]).toMatchObject({ status: 'error' });
    });

    it('PROVIDER_TIMEOUT when no text arrives within the first-text limit', async () => {
      app
        .get(ChatService)
        .setTimeoutsForTests({ firstTextMs: 150, totalMs: 5000 });
      useModels(silentModel());
      const res = await send().expect(200);
      const error = sseChunks(res.text).find((c) => c.type === 'error')!;
      expect(error.errorText).toBe('PROVIDER_TIMEOUT');
      const stored = await rows();
      expect(stored[1]).toMatchObject({
        status: 'error',
        errorCode: 'PROVIDER_TIMEOUT',
      });
    });

    it('PROVIDER_TIMEOUT at the total limit keeps the text received so far', async () => {
      app
        .get(ChatService)
        .setTimeoutsForTests({ firstTextMs: 5000, totalMs: 300 });
      useModels(stallingModel());
      const res = await send().expect(200);
      const error = sseChunks(res.text).find((c) => c.type === 'error')!;
      expect(error.errorText).toBe('PROVIDER_TIMEOUT');
      const stored = await rows();
      expect(stored[1]).toMatchObject({
        status: 'error',
        errorCode: 'PROVIDER_TIMEOUT',
      });
      expect(textOfRow(stored[1]!)).toBe('dở');
    });
  });

  describe('regenerate', () => {
    const regenerate = (over: Record<string, unknown> = {}) =>
      send({
        isNew: false,
        trigger: 'regenerate-message',
        message: undefined,
        ...over,
      });

    it('replaces the old answer when the new one succeeds', async () => {
      useModels(textModel(['bản cũ']));
      await send().expect(200);
      const [, oldAssistant] = await rows();
      const echo = textModel(['bản mới']);
      useModels(echo);
      const res = await regenerate().expect(200);
      expect(streamedText(res.text)).toBe('bản mới');
      const stored = await rows();
      expect(stored.map((r) => r.role)).toEqual(['user', 'assistant']);
      expect(stored[1]!.id).not.toBe(oldAssistant!.id);
      expect(textOfRow(stored[1]!)).toBe('bản mới');
      // The old answer is not part of the context it is replacing.
      expect(promptText(echo)).not.toContain('bản cũ');
    });

    it('keeps the old good answer when the regenerate is rate-limited', async () => {
      useModels(textModel(['bản tốt']));
      await send().expect(200);
      const before = await rows();
      useModels(rateModel());
      const res = await regenerate().expect(200);
      expect(
        sseChunks(res.text).find((c) => c.type === 'error')!.errorText,
      ).toBe('PROVIDER_RATE_LIMITED');
      const after = await rows();
      expect(after.map((r) => r.id)).toEqual(before.map((r) => r.id));
      expect(after[1]).toMatchObject({ status: 'complete' });
      expect(textOfRow(after[1]!)).toBe('bản tốt');
    });

    it('replaces an error row with the new answer', async () => {
      useModels(rateModel());
      await send().expect(200);
      useModels(textModel(['đã ổn']));
      await regenerate().expect(200);
      const stored = await rows();
      expect(stored.map((r) => r.role)).toEqual(['user', 'assistant']);
      expect(stored[1]).toMatchObject({ status: 'complete' });
    });

    it('answers the user message when it is the last one', async () => {
      await prisma.conversation.create({
        data: {
          id: conv,
          userId: userAId,
          title: 't',
          lastMessageAt: new Date(),
        },
      });
      await app
        .get(ConversationsService)
        .saveUserMessage(conv, { id: 'only-user', text: 'một mình' });
      await regenerate().expect(200);
      expect((await rows()).map((r) => r.role)).toEqual(['user', 'assistant']);
    });
  });

  describe('stop', () => {
    it('stores a stopped assistant holding a non-empty prefix of the answer', async () => {
      useModels(slowModel());
      const body = JSON.stringify({
        conversationId: conv,
        isNew: true,
        modelId: MODEL_A,
        trigger: 'submit-message',
        message: userMessage(),
      });
      await new Promise<void>((resolve, reject) => {
        const req = http.request(
          {
            port,
            method: 'POST',
            path: '/api/chat',
            headers: {
              cookie: cookieA,
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(body),
            },
          },
          (res) => {
            let seen = '';
            res.on('data', (buf: Buffer) => {
              seen += buf.toString();
              if (seen.includes('c3 ')) {
                req.destroy();
                resolve();
              }
            });
            res.on('error', () => undefined);
          },
        );
        req.on('error', () => undefined);
        req.write(body);
        req.end();
        setTimeout(() => reject(new Error('no stream data')), 4000);
      });

      let assistant;
      for (let i = 0; i < 40 && !assistant; i++) {
        await new Promise((r) => setTimeout(r, 50));
        assistant = (await rows()).find((r) => r.role === 'assistant');
      }
      expect(assistant).toBeDefined();
      expect(assistant!.status).toBe('stopped');
      const text = textOfRow(assistant!);
      const full = SLOW_PARTS.join('');
      expect(text.length).toBeGreaterThan(0);
      expect(text.length).toBeLessThan(full.length);
      expect(full.startsWith(text)).toBe(true);
    });
  });
});
