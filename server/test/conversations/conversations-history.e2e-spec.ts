import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { ConversationPage } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

async function register(app: INestApplication, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'matkhau2026' })
    .expect(201);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('access_token='))!.split(';')[0]!;
}

describe.skipIf(!hasDb)('conversation history (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;
  let userA: string;
  const T0 = Date.UTC(2026, 0, 1);

  const server = () => app.getHttpServer();
  const get = (cookie: string, query = '') =>
    request(server()).get(`/api/conversations${query}`).set('Cookie', cookie);
  const patch = (cookie: string, id: string, body: unknown) =>
    request(server())
      .patch(`/api/conversations/${id}`)
      .set('Cookie', cookie)
      .send(body as object);
  const del = (cookie: string, id: string) =>
    request(server()).delete(`/api/conversations/${id}`).set('Cookie', cookie);

  async function seed(
    userId: string,
    title: string,
    lastMessageAt: Date,
    id: string = randomUUID(),
    projectId: string | null = null,
  ): Promise<string> {
    await prisma.conversation.create({
      data: { id, userId, title, lastMessageAt, projectId },
    });
    return id;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    // Registering is rate limited: do it once, then only clear conversations.
    cookieA = await register(app, 'a@example.com');
    cookieB = await register(app, 'b@example.com');
    userA = (
      await prisma.user.findUniqueOrThrow({ where: { email: 'a@example.com' } })
    ).id;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.project.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/conversations', () => {
    it('401 without the cookie', async () => {
      await request(server()).get('/api/conversations').expect(401);
    });

    it('pages 25 conversations as 20 + 5 with no duplicates', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 25; i++) {
        ids.push(await seed(userA, `c${i}`, new Date(T0 + i * 1000)));
      }
      const p1 = (await get(cookieA).expect(200)).body as ConversationPage;
      expect(p1.items).toHaveLength(20);
      expect(p1.nextCursor).toEqual(expect.any(String));
      expect(p1.items[0]!.title).toBe('c24');
      expect(typeof p1.items[0]!.lastMessageAt).toBe('string');
      const p2 = (await get(cookieA, `?cursor=${p1.nextCursor}`).expect(200))
        .body as ConversationPage;
      expect(p2.items).toHaveLength(5);
      expect(p2.nextCursor).toBeNull();
      const all = [...p1.items, ...p2.items].map((c) => c.id);
      expect(new Set(all).size).toBe(25);
      expect(new Set(all)).toEqual(new Set(ids));
    });

    it('a conversation created after page 1 does not disturb page 2', async () => {
      for (let i = 0; i < 25; i++) {
        await seed(userA, `c${i}`, new Date(T0 + i * 1000));
      }
      const p1 = (await get(cookieA).expect(200)).body as ConversationPage;
      await seed(userA, 'newest', new Date(T0 + 999_000));
      const p2 = (await get(cookieA, `?cursor=${p1.nextCursor}`).expect(200))
        .body as ConversationPage;
      expect(p2.items.map((c) => c.title)).toEqual([
        'c4',
        'c3',
        'c2',
        'c1',
        'c0',
      ]);
      expect(p2.nextCursor).toBeNull();
    });

    it('identical lastMessageAt split across a page boundary appears once each', async () => {
      const same = new Date(T0);
      const ids = new Set<string>();
      for (let i = 0; i < 5; i++) ids.add(await seed(userA, `s${i}`, same));
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res = (
          await get(
            cookieA,
            `?limit=2${cursor ? `&cursor=${cursor}` : ''}`,
          ).expect(200)
        ).body as ConversationPage;
        seen.push(...res.items.map((c) => c.id));
        cursor = res.nextCursor;
      } while (cursor);
      expect(seen).toHaveLength(5);
      expect(new Set(seen)).toEqual(ids);
    });

    it('exactly limit rows gives a null nextCursor', async () => {
      for (let i = 0; i < 3; i++) await seed(userA, `c${i}`, new Date(T0 + i));
      const res = (await get(cookieA, '?limit=3').expect(200))
        .body as ConversationPage;
      expect(res.items).toHaveLength(3);
      expect(res.nextCursor).toBeNull();
    });

    it.each([
      '?limit=0',
      '?limit=101',
      '?limit=abc',
      '?limit=1.5',
      '?cursor=%25%25%25',
    ])('400 VALIDATION_FAILED for %s', async (query) => {
      const res = await get(cookieA, query);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it("never lists another user's conversations", async () => {
      await seed(userA, 'mine', new Date(T0));
      const res = (await get(cookieB).expect(200)).body as ConversationPage;
      expect(res).toEqual({ items: [], nextCursor: null });
    });
  });

  describe('conversations of a project', () => {
    const project = async (name: string) =>
      (await prisma.project.create({ data: { userId: userA, name } })).id;
    const titles = async (query: string) =>
      (
        (await get(cookieA, query).expect(200)).body as ConversationPage
      ).items.map((c) => c.title);

    it('are only in the list of their own project', async () => {
      const [x, y] = [await project('X'), await project('Y')];
      await seed(userA, 'outside', new Date(T0));
      await seed(userA, 'in x', new Date(T0), undefined, x);
      await seed(userA, 'in y', new Date(T0), undefined, y);
      expect(await titles('')).toEqual(['outside']);
      expect(await titles(`?projectId=${x}`)).toEqual(['in x']);
      expect(await titles(`?projectId=${y}`)).toEqual(['in y']);
    });

    it('are paged apart from the others, 20 + 5 in both lists', async () => {
      const x = await project('X');
      for (let i = 0; i < 25; i++) {
        await seed(userA, `x${i}`, new Date(T0 + i), undefined, x);
        await seed(userA, `o${i}`, new Date(T0 + i));
      }
      for (const [query, prefix] of [
        [`projectId=${x}&`, 'x'],
        ['', 'o'],
      ]) {
        const p1 = (await get(cookieA, `?${query}`).expect(200))
          .body as ConversationPage;
        const p2 = (
          await get(cookieA, `?${query}cursor=${p1.nextCursor}`).expect(200)
        ).body as ConversationPage;
        expect([p1.items.length, p2.items.length]).toEqual([20, 5]);
        expect(p2.nextCursor).toBeNull();
        expect([...p1.items, ...p2.items].map((c) => c.title)).toEqual(
          Array.from({ length: 25 }, (_, i) => `${prefix}${24 - i}`),
        );
      }
    });

    it("404 for another user's, an unknown and a malformed project", async () => {
      const x = await project('X');
      const foreign = await get(cookieB, `?projectId=${x}`);
      expect(foreign.status).toBe(404);
      expect(foreign.body).toEqual({ code: 'NOT_FOUND' });
      await get(cookieA, `?projectId=${randomUUID()}`).expect(404);
      await get(cookieA, '?projectId=nope').expect(404);
      await get(cookieA, '?projectId=').expect(404);
    });

    it('name their project when read, the others say null', async () => {
      const x = await project('X');
      const inside = await seed(userA, 'in x', new Date(T0), undefined, x);
      const outside = await seed(userA, 'outside', new Date(T0));
      const read = async (path: string) =>
        (await get(cookieA, path).expect(200)).body as object;
      const expected = { project: { id: x, name: 'X' } };
      expect(await read(`/${inside}`)).toMatchObject(expected);
      expect(await read(`/${inside}?around=nope`)).toMatchObject(expected);
      expect(await read(`/${outside}`)).toMatchObject({ project: null });
    });
  });

  describe('PATCH /api/conversations/:id', () => {
    it('renames, returns the summary, keeps lastMessageAt and list order', async () => {
      const older = await seed(userA, 'older', new Date(T0));
      const newer = await seed(userA, 'newer', new Date(T0 + 5000));
      const res = await patch(cookieA, older, { title: '  Tên   mới \n ' });
      expect(res.status).toBe(200);
      expect(res.body.conversation).toEqual({
        id: older,
        title: 'Tên mới',
        lastMessageAt: new Date(T0).toISOString(),
      });
      const list = (await get(cookieA).expect(200)).body as ConversationPage;
      expect(list.items.map((c) => c.id)).toEqual([newer, older]);
    });

    it('400 TITLE_EMPTY for a blank title', async () => {
      const id = await seed(userA, 'x', new Date(T0));
      const res = await patch(cookieA, id, { title: '   ' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { title: 'TITLE_EMPTY' },
      });
    });

    it('400 TITLE_TOO_LONG at 101 characters, accepts 100', async () => {
      const id = await seed(userA, 'x', new Date(T0));
      const res = await patch(cookieA, id, { title: 'a'.repeat(101) });
      expect(res.status).toBe(400);
      expect(res.body.fields).toEqual({ title: 'TITLE_TOO_LONG' });
      await patch(cookieA, id, { title: 'a'.repeat(100) }).expect(200);
    });

    it('accepts 100 single-code-point emoji', async () => {
      const id = await seed(userA, 'x', new Date(T0));
      const title = '😀'.repeat(100);
      const res = await patch(cookieA, id, { title });
      expect(res.status).toBe(200);
      expect(res.body.conversation.title).toBe(title);
    });

    it('400 TITLE_TOO_LONG (not 500) when code points exceed the column', async () => {
      const id = await seed(userA, 'x', new Date(T0));
      // 60 ZWJ family emoji: 60 graphemes but ~420 code points.
      const title = '👨‍👩‍👧‍👦'.repeat(60);
      const res = await patch(cookieA, id, { title });
      expect(res.status).toBe(400);
      expect(res.body.fields).toEqual({ title: 'TITLE_TOO_LONG' });
    });

    it('strips NUL and rejects a lone surrogate without a 500', async () => {
      const id = await seed(userA, 'x', new Date(T0));
      const ok = await patch(cookieA, id, { title: 'a\u0000b' });
      expect(ok.status).toBe(200);
      expect(ok.body.conversation.title).toBe('ab');
      const bad = await patch(cookieA, id, { title: 'a\ud800b' });
      expect(bad.status).toBe(400);
      const nul = await patch(cookieA, id, { title: '\u0000' });
      expect(nul.body.fields).toEqual({ title: 'TITLE_EMPTY' });
    });

    it('400 when the title is missing or not a string', async () => {
      const id = await seed(userA, 'x', new Date(T0));
      expect((await patch(cookieA, id, {})).status).toBe(400);
      expect((await patch(cookieA, id, { title: 5 })).status).toBe(400);
    });

    it("404 for another user's conversation and leaves it unchanged", async () => {
      const id = await seed(userA, 'keep', new Date(T0));
      const res = await patch(cookieB, id, { title: 'hacked' });
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ code: 'NOT_FOUND' });
      const row = await prisma.conversation.findUniqueOrThrow({
        where: { id },
      });
      expect(row.title).toBe('keep');
    });

    it('404 for unknown and malformed ids', async () => {
      expect((await patch(cookieA, randomUUID(), { title: 'x' })).status).toBe(
        404,
      );
      expect((await patch(cookieA, 'nope', { title: 'x' })).status).toBe(404);
    });
  });

  describe('DELETE /api/conversations/:id', () => {
    it('204, removes the messages, then 404 the second time', async () => {
      const id = await seed(userA, 'gone', new Date(T0));
      const svc = app.get(ConversationsService);
      await svc.saveUserMessage(id, { id: 'u1', text: 'hi' });
      await svc.saveAssistant(id, {
        id: 'a1',
        text: 'yo',
        modelId: 'm',
        status: 'complete',
      });
      await del(cookieA, id).expect(204);
      expect(
        await prisma.message.count({ where: { conversationId: id } }),
      ).toBe(0);
      expect(await prisma.conversation.count({ where: { id } })).toBe(0);
      const again = await del(cookieA, id);
      expect(again.status).toBe(404);
      expect(again.body).toEqual({ code: 'NOT_FOUND' });
    });

    it("404 for another user's conversation and leaves it intact", async () => {
      const id = await seed(userA, 'keep', new Date(T0));
      await del(cookieB, id).expect(404);
      expect(await prisma.conversation.count({ where: { id } })).toBe(1);
    });

    it('404 for a malformed id', async () => {
      await del(cookieA, 'nope').expect(404);
    });
  });
});
