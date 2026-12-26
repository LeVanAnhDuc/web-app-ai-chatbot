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
import { Logger } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { ChatService } from '../../src/modules/chat/chat.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { UsageService } from '../../src/modules/usage/usage.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { PAGES_PROMPT } from '../../src/modules/chat/system-prompt.js';
import { estimateTokens } from '../../src/modules/usage/estimate.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

/** gemini: its provider day is the Pacific one. */
const A = 'gemini-flash-lite';
/** openrouter: its provider day is the UTC one. */
const B = 'nemotron-lightning';

/** 07:30 UTC is still the day before in California. */
const NOW = new Date('2025-03-05T07:30:00Z');
const UTC_DAY = '2025-03-05';
const PACIFIC_DAY = '2025-03-04';

/** 10 code points, sent after the system prompt that every turn has. */
const QUESTION = 'Câu hỏi 10';
const INPUT_ESTIMATE = estimateTokens(PAGES_PROMPT + QUESTION);

const textStart = { type: 'text-start' as const, id: 't1' };
const delta = (text: string) => ({
  type: 'text-delta' as const,
  id: 't1',
  delta: text,
});

/** Answers `text` and reports `input` / `output` tokens. */
function okModel(input: number, output: number, onCall?: () => void) {
  return new MockLanguageModelV4({
    doStream: async () => {
      onCall?.();
      return {
        stream: simulateReadableStream({
          chunks: [
            textStart,
            delta('Xin chào'),
            { type: 'text-end' as const, id: 't1' },
            {
              type: 'finish' as const,
              finishReason: { unified: 'stop' as const, raw: undefined },
              usage: {
                inputTokens: {
                  total: input,
                  noCache: input,
                  cacheRead: undefined,
                  cacheWrite: undefined,
                },
                outputTokens: {
                  total: output,
                  text: output,
                  reasoning: undefined,
                },
              },
            },
          ],
          initialDelayInMs: null,
          chunkDelayInMs: null,
        }),
      };
    },
  });
}

const providerError = (statusCode: number) =>
  new APICallError({
    message: 'secret-project-123',
    url: 'https://provider.example/v1',
    requestBodyValues: {},
    statusCode,
  });

/** The provider refuses the call. */
const refusingModel = (statusCode: number) =>
  new MockLanguageModelV4({
    doStream: async () => {
      throw providerError(statusCode);
    },
  });

/** Streams 'abcd' (an output estimate of 2 tokens), then fails or stalls. */
const cutModel = (failure?: Error) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(textStart);
          controller.enqueue(delta('abcd'));
          if (failure) {
            controller.enqueue({ type: 'error', error: failure });
            controller.close();
          }
        },
      }),
    }),
  });

/** Never answers. */
const silentModel = () =>
  new MockLanguageModelV4({ doStream: () => new Promise(() => undefined) });

describe.skipIf(!hasDb)('counting model calls (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usage: UsageService;
  let cookie: string;
  let userId: string;
  let port: number;
  let conv: string;

  const useModels = (a: MockLanguageModelV4, b = okModel(1, 1)) =>
    app.get(ModelCatalog).overrideForTests({ [A]: a, [B]: b });

  const question = () => ({
    id: randomUUID(),
    role: 'user',
    parts: [{ type: 'text', text: QUESTION }],
  });
  const chatBody = (over: Record<string, unknown> = {}) => ({
    conversationId: conv,
    isNew: true,
    modelId: A,
    trigger: 'submit-message',
    message: question(),
    ...over,
  });
  const chat = (over: Record<string, unknown> = {}) =>
    request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send(chatBody(over));
  const compareBody = () => ({
    conversationId: conv,
    isNew: true,
    modelIds: [A, B],
    message: question(),
  });
  const compare = () =>
    request(app.getHttpServer())
      .post('/api/chat/compare')
      .set('Cookie', cookie)
      .send(compareBody());

  /** Sends a chat over a real socket and hangs up once `until` resolves or accepts the body so far. */
  const hangUp = (
    until: ((seen: string) => boolean) | Promise<void>,
    over: Record<string, unknown> = {},
  ) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('never hung up')), 4000);
      const req = http.request({
        port,
        method: 'POST',
        path: '/api/chat',
        headers: { cookie, 'content-type': 'application/json' },
      });
      const leave = () => {
        clearTimeout(timer);
        req.destroy();
        resolve();
      };
      req.on('error', () => undefined);
      req.on('response', (res) => {
        let seen = '';
        res.on('data', (buf: Buffer) => {
          seen += buf.toString();
          if (typeof until === 'function' && until(seen)) leave();
        });
        res.on('error', () => undefined);
      });
      if (typeof until !== 'function') void until.then(leave);
      req.end(JSON.stringify(chatBody(over)));
    });

  const day = (d: Date) => d.toISOString().slice(0, 10);
  const userRows = async () =>
    (await prisma.usageDaily.findMany({ orderBy: { modelId: 'asc' } })).map(
      (r) => ({
        userId: r.userId,
        modelId: r.modelId,
        day: day(r.day),
        input: Number(r.inputTokens),
        output: Number(r.outputTokens),
        turns: r.turns,
      }),
    );
  const providerRows = async () =>
    (
      await prisma.providerUsageDaily.findMany({ orderBy: { modelId: 'asc' } })
    ).map((r) => ({
      modelId: r.modelId,
      day: day(r.day),
      requests: r.requests,
      tokens: Number(r.tokens),
    }));
  const userRow = (input: number, output: number, turns = 1, modelId = A) => ({
    userId,
    modelId,
    day: UTC_DAY,
    input,
    output,
    turns,
  });
  const providerRow = (tokens: number, requests = 1) => ({
    modelId: A,
    day: PACIFIC_DAY,
    requests,
    tokens,
  });
  /** A stopped answer is counted after the client is gone. */
  const eventually = (check: () => Promise<void>) =>
    vi.waitFor(check, { timeout: 3000, interval: 25 });

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    usage = app.get(UsageService);
    await resetDb(prisma);
    cookie = await registerUser(app, 'usage@example.com');
    userId = (await prisma.user.findFirstOrThrow()).id;
    // A real socket, so a test can hang up mid-stream.
    const server = app.getHttpServer() as http.Server;
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await prisma.conversation.deleteMany();
    await prisma.usageDaily.deleteMany();
    await prisma.providerUsageDaily.deleteMany();
    conv = randomUUID();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    app.get(ChatService).setTimeoutsForTests();
  });
  afterAll(async () => {
    await app.close();
  });

  describe('POST /chat', () => {
    it('stores what the provider reported', async () => {
      useModels(okModel(120, 34));
      await chat().expect(200);
      expect(await userRows()).toEqual([userRow(120, 34)]);
      expect(await providerRows()).toEqual([providerRow(154)]);
    });

    it('estimates a stop after text', async () => {
      useModels(cutModel());
      await hangUp((seen) => seen.includes('abcd'));
      await eventually(async () => {
        expect(await userRows()).toEqual([userRow(INPUT_ESTIMATE, 2)]);
        expect(await providerRows()).toEqual([providerRow(INPUT_ESTIMATE + 2)]);
      });
    });

    it('estimates the input of a stop before text', async () => {
      const model = silentModel();
      useModels(model);
      const called = vi.waitFor(
        () => expect(model.doStreamCalls).toHaveLength(1),
        { timeout: 3000, interval: 10 },
      );
      await hangUp(called);
      await eventually(async () => {
        expect(await userRows()).toEqual([userRow(INPUT_ESTIMATE, 0)]);
        expect(await providerRows()).toEqual([providerRow(INPUT_ESTIMATE)]);
      });
    });

    it('counts only a request for a failure without text', async () => {
      useModels(refusingModel(500));
      await chat().expect(200);
      expect(await userRows()).toEqual([]);
      expect(await providerRows()).toEqual([providerRow(0)]);
    });

    it('counts only a request for a timeout without text', async () => {
      app
        .get(ChatService)
        .setTimeoutsForTests({ firstTextMs: 50, totalMs: 5000 });
      useModels(silentModel());
      await chat().expect(200);
      expect(await userRows()).toEqual([]);
      expect(await providerRows()).toEqual([providerRow(0)]);
    });

    it('counts nothing for a 429 without text', async () => {
      useModels(refusingModel(429));
      await chat().expect(200);
      expect(await userRows()).toEqual([]);
      expect(await providerRows()).toEqual([]);
    });

    it('estimates a failure after text', async () => {
      useModels(cutModel(providerError(500)));
      await chat().expect(200);
      expect(await userRows()).toEqual([userRow(INPUT_ESTIMATE, 2)]);
      expect(await providerRows()).toEqual([providerRow(INPUT_ESTIMATE + 2)]);
    });

    it('estimates a timeout after text', async () => {
      app
        .get(ChatService)
        .setTimeoutsForTests({ firstTextMs: 5000, totalMs: 100 });
      useModels(cutModel());
      await chat().expect(200);
      expect(await userRows()).toEqual([userRow(INPUT_ESTIMATE, 2)]);
      expect(await providerRows()).toEqual([providerRow(INPUT_ESTIMATE + 2)]);
    });

    it('adds a second stopped answer to the first', async () => {
      useModels(cutModel());
      await hangUp((seen) => seen.includes('abcd'));
      await eventually(async () => expect(await userRows()).toHaveLength(1));
      await hangUp((seen) => seen.includes('abcd'), {
        conversationId: randomUUID(),
      });
      await eventually(async () => {
        expect(await userRows()).toEqual([userRow(INPUT_ESTIMATE * 2, 4, 2)]);
      });
    });

    it('adds up two answers at once', async () => {
      useModels(okModel(10, 5));
      await Promise.all([
        chat().expect(200),
        chat({ conversationId: randomUUID() }).expect(200),
      ]);
      expect(await userRows()).toEqual([userRow(20, 10, 2)]);
      expect(await providerRows()).toEqual([providerRow(30, 2)]);
    });

    it('keeps the count when the conversation is deleted', async () => {
      useModels(okModel(10, 5));
      await chat().expect(200);
      await request(app.getHttpServer())
        .delete(`/api/conversations/${conv}`)
        .set('Cookie', cookie)
        .expect(204);
      expect(await userRows()).toEqual([userRow(10, 5)]);
    });

    it('counts on the day the turn started', async () => {
      useModels(okModel(10, 5, () => vi.setSystemTime('2025-03-06T09:00:00Z')));
      await chat().expect(200);
      expect(await userRows()).toEqual([userRow(10, 5)]);
      expect(await providerRows()).toEqual([providerRow(15)]);
    });
  });

  it('counts one turn for each model of a comparison', async () => {
    useModels(okModel(10, 5), okModel(20, 7));
    await compare().expect(200);
    expect(await userRows()).toEqual([
      userRow(10, 5, 1, A),
      userRow(20, 7, 1, B),
    ]);
    expect(await providerRows()).toEqual([
      providerRow(15),
      { modelId: B, day: UTC_DAY, requests: 1, tokens: 27 },
    ]);
  });

  it('counts the side of a comparison that failed as a request only', async () => {
    useModels(okModel(10, 5), refusingModel(500));
    await compare().expect(200);
    expect(await userRows()).toEqual([userRow(10, 5, 1, A)]);
    expect(await providerRows()).toEqual([
      providerRow(15),
      { modelId: B, day: UTC_DAY, requests: 1, tokens: 0 },
    ]);
  });

  it.each([
    [
      'an answer',
      '/api/chat',
      () => chatBody(),
      () => okModel(10, 5),
      1,
      '"finish"',
    ],
    [
      'a failed answer',
      '/api/chat',
      () => chatBody(),
      () => cutModel(providerError(500)),
      1,
      '"error"',
    ],
    [
      'a comparison',
      '/api/chat/compare',
      () => compareBody(),
      () => okModel(10, 5),
      2,
      '"done"',
    ],
    [
      'a failed comparison',
      '/api/chat/compare',
      () => compareBody(),
      () => cutModel(providerError(500)),
      2,
      '"done"',
    ],
  ])(
    'counts %s before the end is sent and before the conversation is free',
    async (_name, path, makeBody, makeModel, calls, end) => {
      useModels(makeModel(), makeModel());
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const record = vi.spyOn(usage, 'record').mockImplementation(() => gate);
      let body = '';
      const ended = new Promise<void>((resolve) => {
        const req = http.request(
          {
            port,
            method: 'POST',
            path,
            headers: { cookie, 'content-type': 'application/json' },
          },
          (res) => {
            res.on('data', (buf: Buffer) => (body += buf.toString()));
            res.on('end', resolve);
          },
        );
        req.end(JSON.stringify(makeBody()));
      });
      await vi.waitFor(() => {
        expect(record).toHaveBeenCalledTimes(calls);
        expect(body).toMatch(/Xin chào|abcd/);
      });
      const busy = await chat({ isNew: false });
      expect(busy.body).toEqual({ code: 'CHAT_BUSY' });
      expect(body).not.toContain(end);
      release();
      await ended;
      expect(body).toContain(end);
    },
  );

  it('still tells the client of a failure that could be neither stored nor counted', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    vi.spyOn(app.get(ConversationsService), 'putAssistant').mockRejectedValue(
      new Error('down'),
    );
    vi.spyOn(prisma, '$executeRaw').mockRejectedValue(new Error('down'));
    useModels(cutModel(providerError(500)));
    const res = await chat().expect(200);
    expect(res.text).toContain('"errorText":"PROVIDER_UNAVAILABLE"');
    expect(res.text).toContain('[DONE]');
    // One for the answer, one for each counter.
    expect(log).toHaveBeenCalledTimes(3);
  });

  it('ends a failed answer whose client left while it was being counted', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let counting!: () => void;
    const started = new Promise<void>((resolve) => (counting = resolve));
    vi.spyOn(usage, 'record').mockImplementation(() => {
      counting();
      return gate;
    });
    useModels(cutModel(providerError(500)));
    await hangUp(started);
    expect((await chat({ isNew: false })).body).toEqual({ code: 'CHAT_BUSY' });
    release();
    useModels(okModel(10, 5));
    await vi.waitFor(async () => {
      expect((await chat({ isNew: false })).status).toBe(200);
    });
  });

  describe('UsageService.record', () => {
    const entry = (over: { userId?: string } = {}) => ({
      userId,
      modelId: A,
      startedAt: NOW,
      usage: {
        inputTokens: 3,
        outputTokens: 2,
        charged: true,
        requests: 1,
      },
      ...over,
    });

    it('loses nothing when many calls end together', async () => {
      await Promise.all(
        Array.from({ length: 20 }, () => usage.record(entry())),
      );
      expect(await userRows()).toEqual([userRow(60, 40, 20)]);
      expect(await providerRows()).toEqual([providerRow(100, 20)]);
    });

    it('counts tokens and requests without a turn', async () => {
      await usage.record(entry());
      await usage.record({ ...entry(), turns: 0 });
      expect(await userRows()).toEqual([userRow(6, 4, 1)]);
      expect(await providerRows()).toEqual([providerRow(10, 2)]);
    });

    it('never throws: logs a code and still counts the request', async () => {
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const gone = randomUUID();
      await usage.record(entry({ userId: gone }));
      expect(await userRows()).toEqual([]);
      expect(await providerRows()).toEqual([providerRow(5)]);
      expect(log).toHaveBeenCalledTimes(1);
      // 23503: the database's own code for a missing user.
      expect(log.mock.calls[0]![0]).toBe('could not count usage (P2010 23503)');
    });
  });
});
