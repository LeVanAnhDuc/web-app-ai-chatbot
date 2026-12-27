import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { PAGE_CODE_MAX, PAGE_EDITS_MAX } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';
const page = (body: string) =>
  `<!doctype html><html><head><title>Shop</title></head><body>${body}</body></html>`;

describe.skipIf(!hasDb)('page edits (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let svc: ConversationsService;
  let owner: string;
  let other: string;
  let ownerId: string;
  let conv: string;

  const url = () => `/api/conversations/${conv}/page-edits`;
  const save = (over: Record<string, unknown> = {}, cookie = owner) =>
    request(app.getHttpServer())
      .post(url())
      .set('Cookie', cookie)
      .send({
        messageId: 'a1',
        after: 'a1',
        key: 'html:shop',
        code: page('MINE'),
        ...over,
      });
  const list = (cookie = owner) =>
    request(app.getHttpServer()).get(url()).set('Cookie', cookie);

  beforeAll(async () => {
    app = await createTestApp({ GEMINI_API_KEY: 'fake-gemini-key-for-tests' });
    prisma = app.get(PrismaService);
    svc = app.get(ConversationsService);
    await resetDb(prisma);
    owner = await registerUser(app, 'page-a@example.com');
    other = await registerUser(app, 'page-b@example.com');
    ownerId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'page-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    conv = randomUUID();
    await svc.createWithFirstMessage(ownerId, conv, 'Trang', {
      id: 'u1',
      text: 'làm trang',
    });
    await svc.putAssistant(conv, {
      id: 'a1',
      text: `Đây:\n\`\`\`html\n${page('FIRST')}\n\`\`\`\nXong.`,
      modelId: MODEL,
      status: 'complete',
    });
  });
  afterAll(async () => {
    await app.close();
  });

  it('keeps versions in order for their owner alone', async () => {
    const { body } = await save().expect(201);
    await save({ code: page('SECOND') }).expect(201);
    const { edits } = (await list().expect(200)).body;
    expect(edits[0]).toEqual(body.edit);
    expect(edits.map((e: { code: string }) => e.code)).toEqual([
      page('MINE'),
      page('SECOND'),
    ]);
    await list(other).expect(404);
    await save({}, other).expect(404);
    expect(await prisma.pageEdit.count()).toBe(2);
  });

  it('refuses what is not a version of an answer', async () => {
    await save({ messageId: 'u1' }).expect(404);
    await save({ messageId: 'nope' }).expect(404);
    await save({ code: ' ' }).expect(400);
    await save({ code: 'a\0b' }).expect(400);
    const long = await save({ code: 'x'.repeat(PAGE_CODE_MAX + 1) }).expect(
      400,
    );
    expect(long.body.fields).toEqual({ code: 'TEXT_TOO_LONG' });
    conv = 'not-a-uuid';
    await list().expect(404);
  });

  it('stops at the limit, also for two at once', async () => {
    await prisma.pageEdit.createMany({
      data: Array.from({ length: PAGE_EDITS_MAX - 1 }, () => ({
        conversationId: conv,
        messageId: 'a1',
        after: 'a1',
        key: 'k',
        code: 'c',
      })),
    });
    const statuses = await Promise.all([save(), save()]);
    expect(statuses.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
  });

  it('is what the model goes on from', async () => {
    await save().expect(201);
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'text-start' as const, id: 't' },
            { type: 'text-delta' as const, id: 't', delta: 'Vâng' },
            { type: 'text-end' as const, id: 't' },
          ],
        }),
      }),
    });
    app.get(ModelCatalog).overrideForTests({ [MODEL]: model });
    await request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', owner)
      .send({
        conversationId: conv,
        isNew: false,
        modelId: MODEL,
        trigger: 'submit-message',
        message: {
          id: 'u2',
          role: 'user',
          parts: [{ type: 'text', text: 'đổi màu' }],
        },
      })
      .expect(200);
    const prompt = JSON.stringify(model.doStreamCalls[0]!.prompt);
    expect(prompt).toContain('MINE');
    expect(prompt).toContain('changed this page by hand');
    expect(prompt).toContain('Xong.');
    expect(prompt).not.toContain('FIRST');
    // What the answer says is not touched.
    const stored = await prisma.message.findFirstOrThrow({
      where: { conversationId: conv, id: 'a1' },
    });
    expect(JSON.stringify(stored.parts)).toContain('FIRST');
  });

  it('goes with the answer it was made from', async () => {
    await save().expect(201);
    await prisma.message.deleteMany({
      where: { conversationId: conv, id: 'a1' },
    });
    expect(await prisma.pageEdit.count()).toBe(0);
  });
});
