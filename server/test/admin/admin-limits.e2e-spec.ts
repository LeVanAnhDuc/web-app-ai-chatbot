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
import type { INestApplication } from '@nestjs/common';
import type { ProviderQuota } from '@ai-chatbot/shared';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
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
const ROW_A = {
  modelId: A,
  label: 'Gemini 3.5 Flash-Lite',
  provider: 'gemini',
};
const ROW_B = {
  modelId: B,
  label: 'Nemotron 3.5 Lightning',
  provider: 'openrouter',
};
/** In the config too, whether or not their key is set. */
const ROW_G31 = {
  modelId: 'gemini-3-1-flash-lite',
  label: 'Gemini 3.1 Flash-Lite',
  provider: 'gemini',
  dailyTokens: null,
};
const REST = [
  {
    modelId: 'nemotron-super-vl',
    label: 'Nemotron 3.5 Super VL',
    provider: 'openrouter',
  },
  {
    modelId: 'gemma-4-26b',
    label: 'Gemma 4 26B · Cloudflare',
    provider: 'cloudflare',
  },
  {
    modelId: 'cloudflare-gpt-oss-120b',
    label: 'GPT-OSS 120B · Cloudflare',
    provider: 'cloudflare',
  },
  {
    modelId: 'vaaya-deepseek-v4-1-flash',
    label: 'DeepSeek V4.1 Flash',
    provider: 'vaaya',
  },
  {
    modelId: 'vaaya-gpt-oss-120b',
    label: 'GPT-OSS 120B · Vaaya',
    provider: 'vaaya',
  },
  {
    modelId: 'vaaya-gemma-4-26b',
    label: 'Gemma 4 26B · Vaaya',
    provider: 'vaaya',
  },
  {
    modelId: 'groq-gpt-oss-120b',
    label: 'GPT-OSS 120B · Groq',
    provider: 'groq',
  },
  { modelId: 'groq-qwen-3-8-27b', label: 'Qwen 3.8 27B', provider: 'groq' },
].map((row) => ({ ...row, dailyTokens: null }));
const MAX = 1_000_000_000;

const failed = (fields: Record<string, string>) => ({
  code: 'VALIDATION_FAILED',
  fields,
});

/** Answers 'Xin chào' without reporting any usage. */
const okModel = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't1' },
          { type: 'text-delta' as const, id: 't1', delta: 'Xin chào' },
          { type: 'text-end' as const, id: 't1' },
        ],
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });

describe.skipIf(!hasDb)('admin limits (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: string;
  let member: string;
  let memberId: string;

  const get = (path: string) =>
    request(app.getHttpServer()).get(`/api/admin${path}`).set('Cookie', admin);
  const put = (path: string, body?: object) =>
    request(app.getHttpServer())
      .put(`/api/admin${path}`)
      .set('Cookie', admin)
      .send(body);

  const defaults = async () =>
    Object.fromEntries(
      (await prisma.modelLimit.findMany()).map((l) => [
        l.modelId,
        l.dailyTokens,
      ]),
    );
  const own = async (userId = memberId) =>
    Object.fromEntries(
      (await prisma.userModelLimit.findMany({ where: { userId } })).map((l) => [
        l.modelId,
        l.dailyTokens,
      ]),
    );
  /** The member's next message. */
  const chat = () =>
    request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', member)
      .send({
        conversationId: randomUUID(),
        isNew: true,
        modelId: A,
        trigger: 'submit-message',
        message: {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Câu hỏi' }],
        },
      });

  const fetchFn = vi.fn<typeof fetch>();

  beforeAll(async () => {
    // The OpenRouter key is set, so its quota would be asked over the network.
    vi.stubGlobal('fetch', fetchFn);
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    app.get(ModelCatalog).overrideForTests({ [A]: okModel() });
    admin = await registerUser(app, 'admin@example.com');
    await prisma.user.updateMany({ data: { role: 'admin' } });
    member = await registerUser(app, 'member@example.com');
    memberId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'member@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    fetchFn.mockReset();
    fetchFn.mockRejectedValue(new Error('no network in tests'));
    await prisma.usageDaily.deleteMany();
    await prisma.modelLimit.deleteMany();
    await prisma.userModelLimit.deleteMany();
    await prisma.providerLimit.deleteMany();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  describe('GET /admin/limits', () => {
    it('lists every model of the config, without a limit at first', async () => {
      const res = await get('/limits').expect(200);
      expect(res.body).toEqual({
        limits: [
          { ...ROW_A, dailyTokens: null },
          ROW_G31,
          { ...ROW_B, dailyTokens: null },
          ...REST,
        ],
        customAccounts: 0,
      });
    });

    it('counts an account once, and no limit of a retired model', async () => {
      await prisma.modelLimit.create({ data: { modelId: B, dailyTokens: 0 } });
      const adminId = (await prisma.user.findFirstOrThrow({
        where: { role: 'admin' },
      }))!.id;
      await prisma.userModelLimit.createMany({
        data: [
          { userId: memberId, modelId: A, dailyTokens: 1 },
          { userId: memberId, modelId: B, dailyTokens: 2 },
          { userId: adminId, modelId: 'a-retired-model', dailyTokens: 3 },
        ],
      });
      const res = await get('/limits').expect(200);
      expect(res.body).toEqual({
        limits: [
          { ...ROW_A, dailyTokens: null },
          ROW_G31,
          { ...ROW_B, dailyTokens: 0 },
          ...REST,
        ],
        customAccounts: 1,
      });
    });
  });

  // The two routes take the same body.
  describe.each([
    ['PUT /admin/limits', () => '/limits', defaults],
    [
      'PUT /admin/users/:id/limits',
      () => `/users/${memberId}/limits`,
      () => own(),
    ],
  ])('%s', (_name, path, stored) => {
    const save = (limits: unknown) => put(path(), { limits });

    it('sets, replaces and removes; a model not named stays', async () => {
      const res = await save([
        { modelId: A, dailyTokens: 0 },
        { modelId: B, dailyTokens: MAX },
      ]).expect(204);
      expect(res.text).toBe('');
      expect(await stored()).toEqual({ [A]: 0, [B]: MAX });

      await save([{ modelId: A, dailyTokens: 7 }]).expect(204);
      expect(await stored()).toEqual({ [A]: 7, [B]: MAX });

      await save([{ modelId: B, dailyTokens: null }]).expect(204);
      expect(await stored()).toEqual({ [A]: 7 });
    });

    it('removes a limit that is not there without complaint', async () => {
      await save([{ modelId: A, dailyTokens: null }]).expect(204);
      expect(await stored()).toEqual({});
    });

    it.each([-1, 1.5, '5', MAX + 1, undefined, true])(
      'refuses %j as a limit and stores nothing',
      async (dailyTokens) => {
        const res = await save([
          { modelId: B, dailyTokens: 5 },
          { modelId: A, dailyTokens },
        ]).expect(400);
        expect(res.body).toEqual(failed({ limits: 'LIMIT_INVALID' }));
        expect(await stored()).toEqual({});
      },
    );

    it.each(['a-retired-model', 'toString', '\u0000', 5, undefined])(
      'refuses the model %j and stores nothing',
      async (modelId) => {
        const res = await save([
          { modelId: A, dailyTokens: 5 },
          { modelId, dailyTokens: 5 },
        ]).expect(400);
        expect(res.body).toEqual(failed({ limits: 'MODEL_UNAVAILABLE' }));
        expect(await stored()).toEqual({});
      },
    );

    it('refuses the same model twice', async () => {
      const res = await save([
        { modelId: A, dailyTokens: 5 },
        { modelId: A, dailyTokens: null },
      ]).expect(400);
      expect(res.body).toEqual(failed({ limits: 'LIMIT_INVALID' }));
      expect(await stored()).toEqual({});
    });

    it.each([undefined, null, {}, 'x'])('refuses %j as the list', async (l) => {
      const res = await save(l).expect(400);
      expect(res.body).toEqual(failed({ limits: 'REQUIRED' }));
    });

    it('refuses an entry that is not an object', async () => {
      await save([null]).expect(400);
    });

    it('takes saves of the same models at the same time', async () => {
      const list = [
        { modelId: A, dailyTokens: 1 },
        { modelId: B, dailyTokens: 1 },
      ];
      const saves = Array.from({ length: 8 }, (_, i) =>
        save(i % 2 ? list : list.toReversed()),
      );
      const statuses = (await Promise.all(saves)).map((r) => r.status);
      expect(statuses).toEqual(Array(8).fill(204));
    });

    it('applies to the next message', async () => {
      await save([{ modelId: A, dailyTokens: 0 }]).expect(204);
      await chat().expect(429);
      await save([{ modelId: A, dailyTokens: null }]).expect(204);
      await chat().expect(200);
    });
  });

  describe('PUT /admin/users/:id/limits', () => {
    it('leaves the default and every other account alone', async () => {
      await put(`/users/${memberId}/limits`, {
        limits: [{ modelId: A, dailyTokens: 5 }],
      }).expect(204);
      expect(await defaults()).toEqual({});
      expect(await prisma.userModelLimit.count()).toBe(1);
    });

    it.each([5, null])(
      'answers 404 for an unknown account (limit %j)',
      async (dailyTokens) => {
        for (const id of [randomUUID(), 'not-a-uuid']) {
          const res = await put(`/users/${id}/limits`, {
            limits: [{ modelId: A, dailyTokens }],
          }).expect(404);
          expect(res.body).toEqual({ code: 'NOT_FOUND' });
        }
      },
    );
  });

  describe('PUT /admin/provider-limits/:modelId', () => {
    const save = (body?: object, modelId = A) =>
      put(`/provider-limits/${modelId}`, body);
    const stored = () => prisma.providerLimit.findMany();

    it('sets and removes the limits of the key', async () => {
      const res = await save({ requestsPerDay: 0, tokensPerDay: MAX });
      expect([res.status, res.text]).toEqual([204, '']);
      expect(await stored()).toEqual([
        { modelId: A, requestsPerDay: 0, tokensPerDay: MAX },
      ]);
      await save({ requestsPerDay: null, tokensPerDay: 5 }).expect(204);
      expect(await stored()).toEqual([
        { modelId: A, requestsPerDay: null, tokensPerDay: 5 },
      ]);
    });

    it.each([-1, 1.5, '5', MAX + 1, undefined])(
      'refuses %j in either field and stores nothing',
      async (value) => {
        const first = await save({ requestsPerDay: value, tokensPerDay: 1 });
        expect([first.status, first.body]).toEqual([
          400,
          failed({ requestsPerDay: 'LIMIT_INVALID' }),
        ]);
        const second = await save({ requestsPerDay: 1, tokensPerDay: value });
        expect([second.status, second.body]).toEqual([
          400,
          failed({ tokensPerDay: 'LIMIT_INVALID' }),
        ]);
        expect(await stored()).toEqual([]);
      },
    );

    it.each([
      ['an unknown model', 'a-retired-model'],
      ['a model whose provider reports its own limit', B],
    ])('refuses %s', async (_name, modelId) => {
      const res = await save(
        { requestsPerDay: 1, tokensPerDay: 1 },
        modelId,
      ).expect(400);
      expect(res.body).toEqual(failed({ modelId: 'MODEL_UNAVAILABLE' }));
      expect(await stored()).toEqual([]);
    });
  });

  it('GET /admin/providers gives a card per provider, failed ones too', async () => {
    await put(`/provider-limits/${A}`, {
      requestsPerDay: 1000,
      tokensPerDay: null,
    }).expect(204);

    const res = await get('/providers').expect(200);

    const { providers } = res.body as { providers: ProviderQuota[] };
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(providers.map((p) => [p.provider, p.status])).toEqual([
      ['openrouter', 'unavailable'],
      ['gemini', 'ok'],
    ]);
    expect(
      providers[1]!.metrics.map((m) => [m.modelId, m.kind, m.limit]),
    ).toEqual([
      [A, 'requests', 1000],
      [A, 'tokens', null],
      [ROW_G31.modelId, 'requests', null],
      [ROW_G31.modelId, 'tokens', null],
    ]);
  });
});
