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
import type { AdminStats, AdminUserPage } from '@ai-chatbot/shared';
import { AdminGuard } from '../../src/modules/admin/admin.guard.js';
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
const NOW = new Date('2025-03-05T07:30:00Z');
const TODAY = '2025-03-05';
const YESTERDAY = '2025-03-04';
const NOT_FOUND = { code: 'NOT_FOUND' };

describe.skipIf(!hasDb)('admin accounts (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: string;
  let adminId: string;
  let member: string;
  let memberId: string;

  const call = (
    method: 'get' | 'put',
    path: string,
    cookie: string | null,
    body?: object,
  ) => {
    const req = request(app.getHttpServer())[method](`/api/admin${path}`);
    if (cookie) void req.set('Cookie', cookie);
    return req.send(body);
  };
  const setRole = (id: string, role: unknown, cookie = admin) =>
    call('put', `/users/${id}/role`, cookie, { role });
  const roleOf = async (id: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { id } })).role;

  const used = (userId: string, modelId: string, tokens: number, day = TODAY) =>
    prisma.usageDaily.create({
      data: {
        userId,
        modelId,
        day: new Date(`${day}T00:00:00Z`),
        inputTokens: tokens - 1,
        outputTokens: 1,
        turns: 1,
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
    const idOf = async (email: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    admin = await registerUser(app, 'admin@example.com');
    adminId = await idOf('admin@example.com');
    member = await registerUser(app, 'member@example.com');
    memberId = await idOf('member@example.com');
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    fetchFn.mockRejectedValue(new Error('no network in tests'));
    await prisma.user.deleteMany({
      where: { id: { notIn: [adminId, memberId] } },
    });
    await prisma.user.update({
      where: { id: adminId },
      data: { role: 'admin' },
    });
    await prisma.user.update({
      where: { id: memberId },
      data: { role: 'user' },
    });
    await prisma.usageDaily.deleteMany();
    await prisma.modelLimit.deleteMany();
    await prisma.userModelLimit.deleteMany();
    await prisma.providerLimit.deleteMany();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  const LIMITS = { limits: [{ modelId: A, dailyTokens: 5 }] };
  describe.each<
    ['get' | 'put', string, number, valid?: object, invalid?: object]
  >([
    ['get', '/providers', 200],
    [
      'put',
      `/provider-limits/${A}`,
      204,
      { requestsPerDay: 1, tokensPerDay: 1 },
      { requestsPerDay: -1 },
    ],
    ['get', '/limits', 200],
    ['put', '/limits', 204, LIMITS, { limits: 'x' }],
    ['get', '/users', 200],
    ['get', '/users/:id', 200],
    ['put', '/users/:id/limits', 204, LIMITS, { limits: 'x' }],
    ['put', '/users/:id/role', 200, { role: 'admin' }, { role: 'x' }],
  ])('%s /admin%s', (method, template, status, valid, invalid) => {
    const path = () => template.replace(':id', memberId);
    const stored = () =>
      Promise.all([
        prisma.user.findMany({ orderBy: { id: 'asc' } }),
        prisma.modelLimit.findMany(),
        prisma.userModelLimit.findMany(),
        prisma.providerLimit.findMany(),
      ]);

    it('answers 401 without a session', async () => {
      const res = await call(method, path(), null, valid).expect(401);
      expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
    });

    it('looks like an unknown route to a user, whatever is sent', async () => {
      const unknown = await call(method, '/nothing-here', member, valid);
      expect([unknown.status, unknown.body]).toEqual([404, NOT_FOUND]);
      const before = await stored();
      for (const [to, body] of [
        [path(), valid],
        [path(), invalid],
        [`${template.replace(':id', 'not-a-uuid')}?size=10`, valid],
      ] as const) {
        const res = await call(method, to, member, body);
        expect([res.status, res.body]).toEqual([404, unknown.body]);
      }
      expect(await stored()).toEqual(before);
    });

    it('works for an admin, until the role is taken away', async () => {
      const res = await call(method, path(), admin, valid).expect(status);
      if (status === 204) expect(res.text).toBe('');
      else expect(res.body).not.toEqual({});

      await prisma.user.update({
        where: { id: adminId },
        data: { role: 'user' },
      });
      const after = await call(method, path(), admin, valid).expect(404);
      expect(after.body).toEqual(NOT_FOUND);
    });
  });

  describe('GET /admin/stats', () => {
    it('adds up every account, for admins only', async () => {
      await used(adminId, A, 100);
      await used(memberId, A, 40);
      await used(memberId, B, 5, YESTERDAY);
      await used(memberId, B, 9_000, '2025-01-01'); // before the history
      await call('get', '/stats', member).expect(404);
      await call('get', '/stats', null).expect(401);

      const { body } = await call('get', '/stats', admin).expect(200);
      const stats = body as AdminStats;
      expect(stats.history.days).toHaveLength(30);
      expect(stats.history.days.at(-1)).toEqual({
        day: TODAY,
        models: [{ modelId: A, tokens: 140, turns: 2 }],
      });
      expect(stats.history.days.at(-2)!.models).toEqual([
        { modelId: B, tokens: 5, turns: 1 },
      ]);
      expect(stats.history.models.map((m) => m.modelId)).toEqual([A, B]);
      expect(stats.activeUsers.slice(-3)).toEqual([0, 1, 2]);
      expect(stats.users.total).toBe(2);
      expect(stats.files).toEqual({ count: 0, bytes: 0 });
      expect(stats.topUsers).toEqual([
        { id: adminId, email: 'admin@example.com', tokens: 100, turns: 1 },
        { id: memberId, email: 'member@example.com', tokens: 45, turns: 2 },
      ]);
    });
  });

  describe('every route registered under /api/admin', () => {
    interface Layer {
      route?: { path: string; methods: Record<string, boolean> };
    }
    /** Read from the running app, so a route added later is in it. */
    const routes = () => {
      const { router } = app.getHttpAdapter().getInstance() as {
        router: { stack: Layer[] };
      };
      return router.stack
        .flatMap(({ route }) =>
          route
            ? Object.keys(route.methods).map((m) => [m, route.path] as const)
            : [],
        )
        .filter(([, path]) => /^\/api\/admin(\/|$)/.test(path));
    };
    const send = (method: string, path: string, cookie?: string) => {
      // An id that exists: a 404 must come from the guard, not from the handler.
      const url = path.replace(/:\w+/g, memberId);
      const agent = request(app.getHttpServer()) as unknown as Record<
        string,
        (url: string) => request.Test
      >;
      const req = agent[method]!(url);
      return cookie ? req.set('Cookie', cookie) : req;
    };

    it('is found', () => {
      expect(routes()).toContainEqual(['get', '/api/admin/users/:id']);
      expect(routes().length).toBeGreaterThanOrEqual(8);
    });

    it('answers 401 without a session and 404 to a user', async () => {
      const guard = vi.spyOn(AdminGuard.prototype, 'canActivate');
      const answers: unknown[] = [];
      for (const [method, path] of routes()) {
        const none = await send(method, path);
        guard.mockClear();
        const user = await send(method, path, member);
        answers.push([
          `${method} ${path}`,
          none.status,
          user.status,
          guard.mock.calls.length,
        ]);
      }
      expect(answers).toEqual(
        routes().map(([method, path]) => [`${method} ${path}`, 401, 404, 1]),
      );
    });
  });

  describe('GET /admin/users', () => {
    const list = async (query = '') =>
      (await call('get', `/users${query}`, admin).expect(200))
        .body as AdminUserPage;
    const emails = (page: AdminUserPage) => page.items.map((u) => u.email);
    const add = (...added: string[]) =>
      prisma.user.createMany({
        data: added.map((email) => ({ email, passwordHash: 'x' })),
      });
    /** 28 more, so 30 in all. */
    const NAMES = Array.from(
      { length: 28 },
      (_, i) => `user${String(i + 1).padStart(2, '0')}@example.com`,
    );
    const ALL = ['admin@example.com', 'member@example.com', ...NAMES];

    it('gives 25 at a time, ordered by email', async () => {
      await add(...NAMES.toReversed());
      const first = await list();
      expect(emails(first)).toEqual(ALL.slice(0, 25));
      expect(first.total).toBe(30);
      expect(await list('?page=1&size=25')).toEqual(first);

      const second = await list('?page=2');
      expect(emails(second)).toEqual(ALL.slice(25));
      expect(second.total).toBe(30);

      expect(emails(await list('?size=50'))).toEqual(ALL);
      expect(emails(await list('?size=100'))).toEqual(ALL);
    });

    it('gives an empty page past the end, with the true total', async () => {
      expect(await list('?page=9')).toEqual({ items: [], total: 2 });
      expect(await list('?page=9999999&size=100')).toEqual({
        items: [],
        total: 2,
      });
    });

    it.each([
      ['size', '10'],
      ['size', '025'],
      ['size', ''],
      ['page', '0'],
      ['page', '-1'],
      ['page', '1.5'],
      ['page', 'x'],
      ['page', '99999999999999999999'],
    ])('refuses %s=%s', async (name, value) => {
      const res = await call('get', `/users?${name}=${value}`, admin);
      expect([res.status, res.body]).toEqual([
        400,
        { code: 'VALIDATION_FAILED', fields: { [name]: 'REQUIRED' } },
      ]);
    });

    it('refuses a parameter given twice', async () => {
      await call('get', '/users?q=a&q=b', admin).expect(400);
    });

    it('finds part of an email, ignoring case and spaces around it', async () => {
      expect(await list('?q=%20MEMB%20')).toEqual({
        items: [
          {
            id: memberId,
            email: 'member@example.com',
            role: 'user',
            tokensToday: 0,
          },
        ],
        total: 1,
      });
      expect((await list('?q=nobody')).total).toBe(0);
      expect((await list('?q=')).total).toBe(2);
      expect((await list('?q=%20')).total).toBe(2);
    });

    it('takes %, _ and \\ as plain characters', async () => {
      await add('a%b@example.com', 'a_b@example.com', 'a\\b@example.com');
      const found = async (q: string) =>
        emails(await list(`?q=${encodeURIComponent(q)}`));
      expect(await found('%')).toEqual(['a%b@example.com']);
      expect(await found('_')).toEqual(['a_b@example.com']);
      expect(await found('\\')).toEqual(['a\\b@example.com']);
      expect(await found("'")).toEqual([]);
    });

    it('ignores a NUL character, which Postgres refuses', async () => {
      expect((await list('?q=mem%00ber')).total).toBe(1);
    });

    it("adds up today's tokens of each account, in the query of the page", async () => {
      await used(memberId, A, 2_000_000_000);
      await used(memberId, B, 2_000_000_000);
      await used(memberId, A, 9, YESTERDAY);
      await used(adminId, A, 30);
      await add('unused@example.com');
      const raw = vi.spyOn(prisma, '$queryRaw');
      const { items } = await list();
      // The page with its tokens, and the total: never one per account.
      expect(raw).toHaveBeenCalledTimes(2);
      expect(items.map((u) => [u.email, u.role, u.tokensToday])).toEqual([
        ['admin@example.com', 'admin', 30],
        ['member@example.com', 'user', 4_000_000_000],
        ['unused@example.com', 'user', 0],
      ]);
    });
  });

  describe('GET /admin/users/:id', () => {
    it('gives the account, its usage and its limits', async () => {
      await used(memberId, A, 40);
      await used(memberId, B, 50, YESTERDAY);
      await used(adminId, A, 999);
      await prisma.modelLimit.create({
        data: { modelId: A, dailyTokens: 100 },
      });
      await prisma.userModelLimit.createMany({
        data: [
          { userId: memberId, modelId: B, dailyTokens: 0 },
          { userId: adminId, modelId: A, dailyTokens: 7 },
        ],
      });
      const asMember = async (path: string): Promise<unknown> =>
        (
          await request(app.getHttpServer())
            .get(path)
            .set('Cookie', member)
            .expect(200)
        ).body;
      const { createdAt } = await prisma.user.findUniqueOrThrow({
        where: { id: memberId },
      });

      const res = await call('get', `/users/${memberId}`, admin).expect(200);

      expect(res.body).toEqual({
        user: {
          id: memberId,
          email: 'member@example.com',
          role: 'user',
          createdAt: createdAt.toISOString(),
        },
        // The same numbers as the account sees itself.
        today: await asMember('/api/usage/today'),
        history: await asMember('/api/usage/history'),
        limits: [
          {
            modelId: A,
            label: 'Gemini 3.5 Flash-Lite',
            provider: 'gemini',
            dailyTokens: null,
            defaultTokens: 100,
          },
          {
            modelId: 'gemini-3-1-flash-lite',
            label: 'Gemini 3.1 Flash-Lite',
            provider: 'gemini',
            dailyTokens: null,
            defaultTokens: null,
          },
          {
            modelId: B,
            label: 'Nemotron 3.5 Lightning',
            provider: 'openrouter',
            dailyTokens: 0,
            defaultTokens: null,
          },
          {
            modelId: 'nemotron-super-vl',
            label: 'Nemotron 3.5 Super VL',
            provider: 'openrouter',
            dailyTokens: null,
            defaultTokens: null,
          },
          {
            modelId: 'gemma-4-26b',
            label: 'Gemma 4 26B · Cloudflare',
            provider: 'cloudflare',
            dailyTokens: null,
            defaultTokens: null,
          },
          {
            modelId: 'cloudflare-gpt-oss-120b',
            label: 'GPT-OSS 120B · Cloudflare',
            provider: 'cloudflare',
            dailyTokens: null,
            defaultTokens: null,
          },
          {
            modelId: 'vaaya-deepseek-v4-1-flash',
            label: 'DeepSeek V4.1 Flash',
            provider: 'vaaya',
            dailyTokens: null,
            defaultTokens: null,
          },
          {
            modelId: 'vaaya-gpt-oss-120b',
            label: 'GPT-OSS 120B · Vaaya',
            provider: 'vaaya',
            dailyTokens: null,
            defaultTokens: null,
          },
          {
            modelId: 'vaaya-gemma-4-26b',
            label: 'Gemma 4 26B · Vaaya',
            provider: 'vaaya',
            dailyTokens: null,
            defaultTokens: null,
          },
          {
            modelId: 'groq-gpt-oss-120b',
            label: 'GPT-OSS 120B · Groq',
            provider: 'groq',
            dailyTokens: null,
            defaultTokens: null,
          },
          {
            modelId: 'groq-qwen-3-8-27b',
            label: 'Qwen 3.8 27B',
            provider: 'groq',
            dailyTokens: null,
            defaultTokens: null,
          },
        ],
      });
    });

    it.each([randomUUID(), 'not-a-uuid'])('answers 404 for %s', async (id) => {
      const res = await call('get', `/users/${id}`, admin).expect(404);
      expect(res.body).toEqual(NOT_FOUND);
    });
  });

  describe('PUT /admin/users/:id/role', () => {
    it('grants and takes away, at once for a session already open', async () => {
      const granted = await setRole(memberId, 'admin').expect(200);
      expect(granted.body).toEqual({
        user: { id: memberId, email: 'member@example.com', role: 'admin' },
      });
      await call('get', '/limits', member).expect(200);

      await setRole(memberId, 'user').expect(200);
      expect(await roleOf(memberId)).toBe('user');
      await call('get', '/limits', member).expect(404);
    });

    it('changes nothing when the account has the role already', async () => {
      const res = await setRole(memberId, 'user').expect(200);
      expect(res.body).toMatchObject({ user: { role: 'user' } });
    });

    it.each(['user', 'admin'])(
      'refuses to set the own role to %s',
      async (role) => {
        // Postgres takes an upper-case uuid as the same account.
        for (const id of [adminId, adminId.toUpperCase()]) {
          const res = await setRole(id, role).expect(409);
          expect(res.body).toEqual({ code: 'OWN_ROLE' });
        }
        expect(await roleOf(adminId)).toBe('admin');
      },
    );

    it.each([randomUUID(), 'not-a-uuid'])('answers 404 for %s', async (id) => {
      const res = await setRole(id, 'admin').expect(404);
      expect(res.body).toEqual(NOT_FOUND);
    });

    it.each([undefined, null, 'root', ['admin']])(
      'refuses the role %j',
      async (role) => {
        const res = await setRole(memberId, role).expect(400);
        expect(res.body).toEqual({
          code: 'VALIDATION_FAILED',
          fields: { role: 'REQUIRED' },
        });
      },
    );

    /** How many statements wait for a row lock now. */
    const waiting = async () => {
      const [row] = await prisma.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      return row!.n;
    };

    it('leaves one admin when two take the role from each other', async () => {
      await setRole(memberId, 'admin').expect(200);
      let answers!: Promise<request.Response[]>;
      // Held until both wait for the lock, so both have passed the guard.
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE role = 'admin' FOR UPDATE`;
        answers = Promise.all([
          setRole(memberId, 'user', admin),
          setRole(adminId, 'user', member),
        ]);
        await vi.waitFor(async () => expect(await waiting()).toBe(2), 4_000);
      });

      const statuses = (await answers).map((r) => r.status);
      expect(statuses.toSorted((a, b) => a - b)).toEqual([200, 404]);
      expect(await prisma.user.count({ where: { role: 'admin' } })).toBe(1);
    });

    it('does not deadlock over an account promoted meanwhile', async () => {
      // The lowest id, so it is locked before the admin.
      const id = '00000000-0000-4000-8000-000000000001';
      await prisma.user.create({
        data: { id, email: 'new@example.com', passwordHash: 'x' },
      });
      const statuses: Promise<number>[] = [];
      const demote = () =>
        statuses.push(setRole(id, 'user').then((res) => res.status));
      let promotion!: Promise<unknown>;
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${adminId}::uuid FOR UPDATE`;
        // Reads the account while it is no admin yet, then waits for the admin.
        demote();
        await vi.waitFor(async () => expect(await waiting()).toBe(1), 1_500);
        // Goes through only when the first request did not lock the account.
        let promoted = 0;
        promotion = prisma.user
          .update({ where: { id }, data: { role: 'admin' } })
          .then(() => (promoted = 1));
        await vi.waitFor(
          async () => expect((await waiting()) + promoted).toBe(2),
          1_500,
        );
        demote();
        await vi.waitFor(
          async () => expect((await waiting()) + promoted).toBe(3),
          1_500,
        );
      });

      await promotion;
      expect(await Promise.all(statuses)).toEqual([200, 200]);
    });
  });
});
