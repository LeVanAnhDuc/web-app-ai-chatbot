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
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { UsageService } from '../../src/modules/usage/usage.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const A = 'gemini-flash-lite';
const B = 'nemotron-lightning';

const NOW = new Date('2025-03-05T07:30:00Z');
const TODAY = '2025-03-05';
const YESTERDAY = '2025-03-04';

/** Answers 'Xin chào' and reports 10 + 5 tokens. */
const okModel = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't1' },
          { type: 'text-delta' as const, id: 't1', delta: 'Xin chào' },
          { type: 'text-end' as const, id: 't1' },
          {
            type: 'finish' as const,
            finishReason: { unified: 'stop' as const, raw: undefined },
            usage: {
              inputTokens: {
                total: 10,
                noCache: 10,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: { total: 5, text: 5, reasoning: undefined },
            },
          },
        ],
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });

describe.skipIf(!hasDb)('daily quota (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usage: UsageService;
  let cookie: string;
  let userId: string;
  let otherId: string;
  let conv: string;
  let modelA: MockLanguageModelV4;
  let modelB: MockLanguageModelV4;

  const question = (text = 'Câu hỏi') => ({
    id: randomUUID(),
    role: 'user',
    parts: [{ type: 'text', text }],
  });
  const post = (path: string, body: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post(path)
      .set('Cookie', cookie)
      .send({ conversationId: conv, isNew: true, ...body });
  const chat = (over: Record<string, unknown> = {}) =>
    post('/api/chat', {
      modelId: A,
      trigger: 'submit-message',
      message: question(),
      ...over,
    });
  const compare = (modelIds = [A, B]) =>
    post('/api/chat/compare', { modelIds, message: question() });

  const limit = (modelId: string, dailyTokens: number) =>
    prisma.modelLimit.create({ data: { modelId, dailyTokens } });
  const ownLimit = (modelId: string, dailyTokens: number, id = userId) =>
    prisma.userModelLimit.create({
      data: { userId: id, modelId, dailyTokens },
    });
  /** Input and output both count, so the total is split over the two. */
  const used = (modelId: string, tokens: number, day = TODAY, id = userId) =>
    prisma.usageDaily.create({
      data: {
        userId: id,
        modelId,
        day: new Date(`${day}T00:00:00Z`),
        inputTokens: tokens - 1,
        outputTokens: 1,
        turns: 1,
      },
    });

  const messages = () =>
    prisma.message.findMany({
      where: { conversationId: conv },
      orderBy: { seq: 'asc' },
    });
  const calls = () => [
    modelA.doStreamCalls.length,
    modelB.doStreamCalls.length,
  ];

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    usage = app.get(UsageService);
    await resetDb(prisma);
    const idOf = async (email: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    await registerUser(app, 'other@example.com');
    otherId = await idOf('other@example.com');
    cookie = await registerUser(app, 'quota@example.com');
    userId = await idOf('quota@example.com');
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await prisma.conversation.deleteMany();
    await prisma.usageDaily.deleteMany();
    await prisma.modelLimit.deleteMany();
    await prisma.userModelLimit.deleteMany();
    conv = randomUUID();
    modelA = okModel();
    modelB = okModel();
    app.get(ModelCatalog).overrideForTests({ [A]: modelA, [B]: modelB });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await app.close();
  });

  describe('which limit applies', () => {
    /** The models that are refused, or none. */
    const refused = async (modelIds = [A], now = NOW) => {
      try {
        await usage.assertWithinQuota(userId, modelIds, now);
        return [];
      } catch (err) {
        expect(err).toMatchObject({
          status: 429,
          response: { code: 'QUOTA_EXCEEDED' },
        });
        return (err as { response: { modelIds: string[] } }).response.modelIds;
      }
    };

    it('never refuses without a limit', async () => {
      await used(A, 2_000_000_000);
      expect(await refused()).toEqual([]);
    });

    it.each([
      [99, []],
      [100, [A]],
      [101, [A]],
    ])('used %i of 100 refuses %j', async (tokens, expected) => {
      await limit(A, 100);
      await used(A, tokens);
      expect(await refused()).toEqual(expected);
    });

    it('takes an own limit above the default', async () => {
      await limit(A, 100);
      await ownLimit(A, 200);
      await used(A, 150);
      expect(await refused()).toEqual([]);
    });

    it('takes an own limit below the default', async () => {
      await limit(A, 200);
      await ownLimit(A, 100);
      await used(A, 150);
      expect(await refused()).toEqual([A]);
    });

    it('takes an own limit of 0, not the default', async () => {
      await limit(A, 100);
      await ownLimit(A, 0);
      expect(await refused()).toEqual([A]);
    });

    it('takes an own limit without a default', async () => {
      await ownLimit(A, 100);
      await used(A, 100);
      expect(await refused()).toEqual([A]);
    });

    it("looks at nobody else's limit or usage", async () => {
      await limit(A, 100);
      await ownLimit(A, 0, otherId);
      await used(A, 100, TODAY, otherId);
      expect(await refused()).toEqual([]);
    });

    it('starts again at 00:00 UTC', async () => {
      await limit(A, 100);
      await used(A, 100, YESTERDAY);
      const refusedAt = (iso: string) => refused([A], new Date(iso));
      expect(await refusedAt(`${YESTERDAY}T23:59:59.999Z`)).toEqual([A]);
      expect(await refusedAt(`${TODAY}T00:00:00.000Z`)).toEqual([]);
    });

    it('names every used-up model in the order asked', async () => {
      await limit(A, 0);
      await limit(B, 0);
      expect(await refused([B, A])).toEqual([B, A]);
      expect(await refused([A, B])).toEqual([A, B]);
    });

    it('lists the limits of a user', async () => {
      await limit(A, 100);
      await limit(B, 300);
      await ownLimit(A, 0);
      await ownLimit(B, 5, otherId);
      expect(await usage.limitsFor(userId)).toEqual(
        new Map([
          [A, 0],
          [B, 300],
        ]),
      );
    });
  });

  describe('the day of a turn', () => {
    /** 00:00 UTC passes between the check and the count. */
    const crossMidnight = () => {
      const check = usage.assertWithinQuota.bind(usage);
      const checked = vi
        .spyOn(usage, 'assertWithinQuota')
        .mockImplementation(async (...args) => {
          await check(...args);
          vi.setSystemTime(new Date(`${TODAY}T24:00:00Z`));
        });
      const recorded = vi.spyOn(usage, 'record');
      return {
        checked: () => checked.mock.calls.map(([, , now]) => now),
        recorded: () => recorded.mock.calls.map(([entry]) => entry.startedAt),
      };
    };

    it.each([
      ['chat', () => chat(), 1],
      ['compare', () => compare(), 2],
    ])('is checked and counted alike in %s', async (_name, send, calls) => {
      const times = crossMidnight();
      await send().expect(200);

      const [checkedAt] = times.checked();
      expect(checkedAt).toEqual(NOW);
      expect(times.recorded()).toHaveLength(calls);
      for (const at of times.recorded()) expect(at).toBe(checkedAt);
      const days = (await prisma.usageDaily.findMany()).map((r) => r.day);
      expect(days).toEqual(Array(calls).fill(new Date(TODAY)));
    });
  });

  describe('POST /chat', () => {
    it('refuses the first message of a new conversation and stores nothing', async () => {
      await limit(A, 0);
      const res = await chat().expect(429);
      expect(res.body).toEqual({ code: 'QUOTA_EXCEEDED', modelIds: [A] });
      expect(await prisma.conversation.count()).toBe(0);
      expect(calls()).toEqual([0, 0]);
    });

    it('lets the turn that crosses the limit finish, then refuses the next', async () => {
      await limit(A, 100);
      await used(A, 99);
      await chat().expect(200);
      expect(await messages()).toHaveLength(2);
      await chat({ isNew: false }).expect(429);
      expect(await messages()).toHaveLength(2);
    });

    it('still answers with another model', async () => {
      await limit(A, 0);
      await chat({ modelId: B }).expect(200);
      expect(calls()).toEqual([0, 1]);
    });

    it('refuses an admin too', async () => {
      await prisma.user.update({
        where: { id: userId },
        data: { role: 'admin' },
      });
      try {
        await limit(A, 0);
        await chat().expect(429);
      } finally {
        await prisma.user.update({
          where: { id: userId },
          data: { role: 'user' },
        });
      }
    });

    it('keeps every message when an edit is refused', async () => {
      const first = question();
      await chat({ message: first }).expect(200);
      await chat({ isNew: false }).expect(200);
      const before = await messages();
      expect(before).toHaveLength(4);
      await limit(A, 0);
      await chat({
        isNew: false,
        message: question('Đã sửa'),
        replaceFrom: first.id,
        removes: before.slice(1).map((m) => m.id),
      }).expect(429);
      expect(await messages()).toEqual(before);
    });

    it('keeps the old answer when a regenerate is refused', async () => {
      await chat().expect(200);
      const before = await messages();
      await limit(A, 0);
      await chat({
        isNew: false,
        trigger: 'regenerate-message',
        message: undefined,
      }).expect(429);
      expect(await messages()).toEqual(before);
      expect(calls()).toEqual([1, 0]);
    });

    it.each([
      ['limits', () => vi.spyOn(usage, 'limitsFor')],
      ['counts', () => vi.spyOn(prisma.usageDaily, 'findMany')],
    ])(
      'fails, and stores nothing, when the %s cannot be read',
      async (_name, spy) => {
        vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        spy().mockRejectedValue(new Error('db'));
        const res = await chat().expect(500);
        expect(res.body).toEqual({ code: 'INTERNAL' });
        expect(await prisma.conversation.count()).toBe(0);
        expect(calls()).toEqual([0, 0]);
      },
    );
  });

  describe('POST /chat/compare', () => {
    it.each([
      ['the first', [A]],
      ['the second', [B]],
      ['both', [A, B]],
    ])(
      'refuses the whole turn when %s is used up',
      async (_name, usedUp: string[]) => {
        for (const modelId of usedUp) await limit(modelId, 0);
        const res = await compare().expect(429);
        expect(res.body).toEqual({ code: 'QUOTA_EXCEEDED', modelIds: usedUp });
        expect(await prisma.conversation.count()).toBe(0);
        expect(calls()).toEqual([0, 0]);
      },
    );

    it('answers when both are below their limit', async () => {
      await limit(A, 100);
      await limit(B, 100);
      await compare().expect(200);
      expect(calls()).toEqual([1, 1]);
    });
  });
});
