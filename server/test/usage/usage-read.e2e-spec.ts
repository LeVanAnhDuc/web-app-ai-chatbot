import 'reflect-metadata';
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
import type { UsageHistory, UsageToday } from '@ai-chatbot/shared';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const A = 'gemini-flash-lite';
const B = 'nemotron-lightning';
/** Not in models.config.ts any more. */
const GONE = 'a-retired-model';

const INFO_A = {
  modelId: A,
  label: 'Gemini 3.5 Flash-Lite',
  provider: 'gemini',
};
const INFO_B = {
  modelId: B,
  label: 'Nemotron 3.5 Lightning',
  provider: 'openrouter',
};
const INFO_GONE = { modelId: GONE, label: GONE, provider: null };

const UNUSED = { used: 0, limit: null, turns: 0 };

const NOW = new Date('2025-03-05T07:30:00Z');
const TODAY = '2025-03-05';
const YESTERDAY = '2025-03-04';
/** The 30th day back, today included, and the one before it. */
const OLDEST = '2025-02-04';
const TOO_OLD = '2025-02-03';

describe.skipIf(!hasDb)('reading usage (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookie: string;
  let userId: string;
  let otherId: string;

  const get = (path: string) =>
    request(app.getHttpServer()).get(path).set('Cookie', cookie).expect(200);
  const today = async () => (await get('/api/usage/today')).body as UsageToday;
  const history = async () =>
    (await get('/api/usage/history')).body as UsageHistory;

  /** Input and output both count, so the total is split over the two. */
  const used = (
    modelId: string,
    tokens: number,
    { day = TODAY, turns = 1, id = userId } = {},
  ) =>
    prisma.usageDaily.create({
      data: {
        userId: id,
        modelId,
        day: new Date(`${day}T00:00:00Z`),
        inputTokens: tokens - 1,
        outputTokens: 1,
        turns,
      },
    });

  /** As if the provider key of every other model had been removed. */
  const onlyAvailable = (...ids: string[]) => {
    const catalog = app.get(ModelCatalog);
    const models = catalog.available().filter((m) => ids.includes(m.id));
    vi.spyOn(catalog, 'available').mockReturnValue(models);
  };

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    const idOf = async (email: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    await registerUser(app, 'other@example.com');
    otherId = await idOf('other@example.com');
    cookie = await registerUser(app, 'reader@example.com');
    userId = await idOf('reader@example.com');
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await prisma.usageDaily.deleteMany();
    await prisma.modelLimit.deleteMany();
    await prisma.userModelLimit.deleteMany();
    onlyAvailable(A, B);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await app.close();
  });

  it.each(['/api/usage/today', '/api/usage/history'])(
    'answers 401 on %s without a session',
    async (path) => {
      const res = await request(app.getHttpServer()).get(path).expect(401);
      expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
    },
  );

  describe('GET /usage/today', () => {
    it('gives a new account every available model, unused and unlimited', async () => {
      expect(await today()).toEqual({
        resetsAt: '2025-03-06T00:00:00.000Z',
        models: [
          { ...INFO_A, ...UNUSED },
          { ...INFO_B, ...UNUSED },
        ],
      });
    });

    it("counts input and output of today's turns only", async () => {
      await used(A, 120, { turns: 3 });
      await used(B, 999, { day: YESTERDAY });
      expect((await today()).models).toEqual([
        { ...INFO_A, used: 120, limit: null, turns: 3 },
        { ...INFO_B, ...UNUSED },
      ]);
    });

    it('gives the limit that applies to the account', async () => {
      await prisma.modelLimit.createMany({
        data: [
          { modelId: A, dailyTokens: 100 },
          { modelId: B, dailyTokens: 200 },
        ],
      });
      await prisma.userModelLimit.createMany({
        data: [
          { userId, modelId: A, dailyTokens: 0 },
          { userId: otherId, modelId: B, dailyTokens: 5 },
        ],
      });
      expect((await today()).models.map((m) => m.limit)).toEqual([0, 200]);
    });

    it('adds a used model that left the catalog, named by its id', async () => {
      await used(GONE, 40);
      expect((await today()).models).toEqual([
        { ...INFO_A, ...UNUSED },
        { ...INFO_B, ...UNUSED },
        { ...INFO_GONE, used: 40, limit: null, turns: 1 },
      ]);
    });

    it('keeps the name of a used model whose provider key is gone', async () => {
      onlyAvailable(A);
      await used(B, 40);
      expect((await today()).models).toEqual([
        { ...INFO_A, ...UNUSED },
        { ...INFO_B, used: 40, limit: null, turns: 1 },
      ]);
    });

    it('leaves out an unused model whose provider key is gone', async () => {
      onlyAvailable(A);
      await used(B, 40, { day: YESTERDAY });
      expect((await today()).models).toEqual([{ ...INFO_A, ...UNUSED }]);
    });

    it('moves to the next day at 00:00 UTC', async () => {
      await used(A, 40);
      vi.setSystemTime(new Date(`${TODAY}T23:59:59.999Z`));
      const before = await today();
      expect(before.resetsAt).toBe('2025-03-06T00:00:00.000Z');
      expect(before.models[0]!.used).toBe(40);

      vi.setSystemTime(new Date('2025-03-06T00:00:00.000Z'));
      const after = await today();
      expect(after.resetsAt).toBe('2025-03-07T00:00:00.000Z');
      expect(after.models[0]!.used).toBe(0);
    });

    it("never shows another account's usage", async () => {
      await used(A, 40, { id: otherId });
      await used(GONE, 40, { id: otherId });
      expect((await today()).models).toEqual([
        { ...INFO_A, ...UNUSED },
        { ...INFO_B, ...UNUSED },
      ]);
    });
  });

  describe('GET /usage/history', () => {
    it('gives 30 empty days, oldest first, to a new account', async () => {
      const { days, models } = await history();
      expect(models).toEqual([]);
      expect(days).toHaveLength(30);
      expect(days[0]!.day).toBe(OLDEST);
      expect(days[29]!.day).toBe(TODAY);
      const dates = days.map((d) => d.day);
      expect(new Set(dates).size).toBe(30);
      expect(dates).toEqual(dates.toSorted());
      expect(days.every((d) => d.models.length === 0)).toBe(true);
    });

    it('puts each count on its day and leaves out day 31', async () => {
      await used(A, 10, { day: TOO_OLD });
      await used(A, 20, { day: OLDEST, turns: 2 });
      await used(B, 30, { day: YESTERDAY });
      await used(A, 40);
      await used(B, 50, { turns: 5 });
      const { days } = await history();
      expect(days.filter((d) => d.models.length > 0)).toEqual([
        { day: OLDEST, models: [{ modelId: A, tokens: 20, turns: 2 }] },
        { day: YESTERDAY, models: [{ modelId: B, tokens: 30, turns: 1 }] },
        {
          day: TODAY,
          models: [
            { modelId: A, tokens: 40, turns: 1 },
            { modelId: B, tokens: 50, turns: 5 },
          ],
        },
      ]);
    });

    it('names the models of those days only, in catalog order, gone ones last', async () => {
      onlyAvailable(A);
      await used(GONE, 10, { day: OLDEST });
      await used(B, 10, { day: YESTERDAY });
      await used(A, 10);
      expect((await history()).models).toEqual([INFO_A, INFO_B, INFO_GONE]);

      await prisma.usageDaily.deleteMany();
      await used(B, 10);
      await used(A, 10, { day: TOO_OLD });
      expect((await history()).models).toEqual([INFO_B]);
    });

    it('gives a total past the 32-bit range as a number', async () => {
      await used(A, 2_000_000_000, { day: YESTERDAY });
      await prisma.usageDaily.updateMany({
        data: { outputTokens: 2_000_000_000 },
      });
      const { days } = await history();
      expect(days[28]!.models[0]!.tokens).toBe(3_999_999_999);
    });

    it("never shows another account's usage", async () => {
      await used(A, 40, { id: otherId });
      await used(GONE, 40, { day: YESTERDAY, id: otherId });
      const { days, models } = await history();
      expect(models).toEqual([]);
      expect(days.flatMap((d) => d.models)).toEqual([]);
    });
  });
});
