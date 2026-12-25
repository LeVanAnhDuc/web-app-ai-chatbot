import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';

interface Page {
  messages: { id: string }[];
  olderCursor: string | null;
  aroundFound?: boolean;
}

async function register(app: INestApplication, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'matkhau2026' })
    .expect(201);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('access_token='))!.split(';')[0]!;
}

describe.skipIf(!hasDb)('message pages (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;
  let userAId: string;

  beforeAll(async () => {
    app = await createTestApp({ GEMINI_API_KEY: 'fake-gemini-key-for-tests' });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await register(app, 'page-a@example.com');
    cookieB = await register(app, 'page-b@example.com');
    userAId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'page-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  /** Messages m0..m(n-1), alternating user and assistant. */
  async function seed(count: number): Promise<string> {
    const id = randomUUID();
    await prisma.conversation.create({
      data: { id, userId: userAId, title: 't', lastMessageAt: new Date() },
    });
    await addMessages(id, 0, count);
    return id;
  }
  async function addMessages(id: string, from: number, to: number) {
    await prisma.message.createMany({
      data: Array.from({ length: to - from }, (_, k) => {
        const i = from + k;
        const user = i % 2 === 0;
        return {
          id: `m${i}`,
          conversationId: id,
          role: user ? ('user' as const) : ('assistant' as const),
          parts: [{ type: 'text', text: `text-${i}.` }],
          ...(user ? {} : { modelId: MODEL }),
        };
      }),
    });
  }

  const get = (path: string, cookie = cookieA) =>
    request(app.getHttpServer())
      .get(`/api/conversations/${path}`)
      .set('Cookie', cookie);
  const read = async (path: string): Promise<Page> =>
    (await get(path).expect(200)).body as Page;
  const older = (id: string, cursor: string | null) =>
    read(`${id}/messages?cursor=${cursor}`);
  const ids = (page: Page) => page.messages.map((m) => m.id);
  const range = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, k) => `m${from + k}`);

  it('65 messages come as 30, 30 and 5, oldest first, no gap and no repeat', async () => {
    const id = await seed(65);
    const first = await read(id);
    expect(ids(first)).toEqual(range(35, 65));
    expect(first).not.toHaveProperty('aroundFound');
    const second = await older(id, first.olderCursor);
    expect(ids(second)).toEqual(range(5, 35));
    const third = await older(id, second.olderCursor);
    expect(ids(third)).toEqual(range(0, 5));
    expect(third.olderCursor).toBeNull();
    expect(JSON.stringify([first, second, third])).not.toContain('seq');
  });

  it('exactly one page has no older cursor', async () => {
    const page = await read(await seed(30));
    expect(page.messages).toHaveLength(30);
    expect(page.olderCursor).toBeNull();
  });

  it('honours limit', async () => {
    const page = await read(`${await seed(12)}/messages?limit=5`);
    expect(ids(page)).toEqual(range(7, 12));
    expect(page.olderCursor).not.toBeNull();
  });

  it('a message that arrives between two pages shifts nothing', async () => {
    const id = await seed(65);
    const first = await read(id);
    await addMessages(id, 65, 67);
    expect(ids(await older(id, first.olderCursor))).toEqual(range(5, 35));
  });

  describe('around', () => {
    it('runs from 10 messages before a middle one to the newest', async () => {
      const id = await seed(65);
      const page = await read(`${id}?around=m20`);
      expect(page.aroundFound).toBe(true);
      expect(ids(page)).toEqual(range(10, 65));
      expect(ids(await older(id, page.olderCursor))).toEqual(range(0, 10));
    });

    it('works for the first message, with nothing older left', async () => {
      const page = await read(`${await seed(65)}?around=m0`);
      expect(page.aroundFound).toBe(true);
      expect(ids(page)).toEqual(range(0, 65));
      expect(page.olderCursor).toBeNull();
    });

    it('answers the newest page when the message does not exist', async () => {
      const page = await read(`${await seed(65)}?around=gone`);
      expect(page.aroundFound).toBe(false);
      expect(ids(page)).toEqual(range(35, 65));
      expect(page.olderCursor).not.toBeNull();
    });

    it('reaches 500 messages back and no further', async () => {
      const id = await seed(511);
      const last = await read(`${id}?around=m11`);
      expect(last.aroundFound).toBe(true);
      expect(ids(last)).toEqual(range(11, 511));
      expect(ids(await older(id, last.olderCursor))).toEqual(range(0, 11));
      const tooFar = await read(`${id}?around=m10`);
      expect(tooFar.aroundFound).toBe(false);
      expect(ids(tooFar)).toEqual(range(481, 511));
    });

    it("does not find another conversation's message", async () => {
      const id = await seed(2);
      const other = randomUUID();
      await prisma.conversation.create({
        data: {
          id: other,
          userId: userAId,
          title: 't',
          lastMessageAt: new Date(),
        },
      });
      await prisma.message.create({
        data: {
          id: 'elsewhere',
          conversationId: other,
          role: 'user',
          parts: [{ type: 'text', text: 'x' }],
        },
      });
      const page = await read(`${id}?around=elsewhere`);
      expect(page.aroundFound).toBe(false);
      expect(ids(page)).toEqual(['m0', 'm1']);
    });

    it('400, never 500, for a value that cannot be a message id', async () => {
      const id = await seed(2);
      for (const bad of ['%00', '', 'x'.repeat(129)]) {
        const res = await get(`${id}?around=${bad}`);
        expect(res.status).toBe(400);
      }
    });
  });

  describe('refusals', () => {
    it('400 for a cursor of another conversation, a malformed one and a bad limit', async () => {
      const a = await seed(40);
      const b = await seed(40);
      const cursor = (await read(a)).olderCursor;
      for (const query of [
        `cursor=${cursor}`,
        'cursor=nonsense',
        'limit=101',
        'limit=0',
        'limit=x',
      ]) {
        const res = await get(`${b}/messages?${query}`);
        expect([query, res.status]).toEqual([query, 400]);
        expect(res.body.code).toBe('VALIDATION_FAILED');
      }
    });

    it("404 for another user's conversation, with or without its cursor", async () => {
      const id = await seed(40);
      const cursor = (await read(id)).olderCursor;
      for (const path of [
        `${id}/messages`,
        `${id}/messages?cursor=${cursor}`,
        `${id}?around=m1`,
        'not-a-uuid/messages',
      ]) {
        const res = await get(path, cookieB);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ code: 'NOT_FOUND' });
      }
    });

    it('401 without the cookie', async () => {
      const id = await seed(1);
      const res = await request(app.getHttpServer()).get(
        `/api/conversations/${id}/messages`,
      );
      expect(res.status).toBe(401);
    });
  });

  it('the AI still gets messages older than the first page', async () => {
    const id = await seed(65);
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'text-start' as const, id: 't' },
            { type: 'text-delta' as const, id: 't', delta: 'ok' },
            { type: 'text-end' as const, id: 't' },
          ],
          initialDelayInMs: null,
          chunkDelayInMs: null,
        }),
      }),
    });
    app.get(ModelCatalog).overrideForTests({ [MODEL]: model });
    await request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookieA)
      .send({
        conversationId: id,
        isNew: false,
        modelId: MODEL,
        trigger: 'submit-message',
        message: {
          id: 'new',
          role: 'user',
          parts: [{ type: 'text', text: 'câu mới' }],
        },
      })
      .expect(200);
    const prompt = JSON.stringify(model.doStreamCalls[0]!.prompt);
    expect(prompt).toContain('text-0.');
    expect(prompt).toContain('câu mới');
  });
});
