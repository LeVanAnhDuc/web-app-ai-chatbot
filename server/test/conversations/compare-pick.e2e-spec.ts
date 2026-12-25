import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import type { StoredAssistant } from '../../src/modules/conversations/conversations.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

describe.skipIf(!hasDb)('POST /api/conversations/:id/compare/:c/pick', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let svc: ConversationsService;
  let cookieA: string;
  let cookieB: string;
  let userAId: string;
  let conv: string;
  let compareId: string;

  const answer = (
    id: string,
    over: Partial<StoredAssistant> = {},
  ): StoredAssistant => ({
    id,
    text: `đáp ${id}`,
    modelId: 'm',
    status: 'complete',
    ...over,
  });
  const pick = (
    messageId: unknown,
    { cookie = cookieA, id = conv, pair = compareId } = {},
  ) =>
    request(app.getHttpServer())
      .post(`/api/conversations/${id}/compare/${pair}/pick`)
      .set('Cookie', cookie)
      .send({ messageId });
  const picked = async () =>
    Object.fromEntries(
      (
        await prisma.message.findMany({
          where: { conversationId: conv, role: 'assistant' },
        })
      ).map((m) => [m.id, m.picked]),
    );

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    svc = app.get(ConversationsService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'pick-a@example.com');
    cookieB = await registerUser(app, 'pick-b@example.com');
    userAId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'pick-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    conv = randomUUID();
    compareId = randomUUID();
    await svc.createWithFirstMessage(userAId, conv, 'Tên', {
      id: 'u1',
      text: 'hỏi',
    });
    await svc.savePair(conv, compareId, [answer('l'), answer('r')]);
  });
  afterAll(async () => {
    await app.close();
  });

  it('200, and the next turn is given only the picked answer', async () => {
    const { lastMessageAt } = await prisma.conversation.findFirstOrThrow();
    const res = await pick('r');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ messageId: 'r' });
    expect(await picked()).toEqual({ l: false, r: true });
    expect((await svc.loadContext(conv)).map((m) => m.id)).toEqual(['u1', 'r']);
    // Picking writes no message, so the history list keeps its order (invariant 14).
    expect(
      (await prisma.conversation.findFirstOrThrow()).lastMessageAt,
    ).toEqual(lastMessageAt);
  });

  it('the same pick again is fine, the other side afterwards is a 409', async () => {
    await pick('l').expect(200);
    await pick('l').expect(200);
    const res = await pick('r');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: 'CONVERSATION_CHANGED' });
    expect(await picked()).toEqual({ l: true, r: false });
  });

  it('a stopped answer with text can be picked', async () => {
    await prisma.message.updateMany({
      where: { id: 'l' },
      data: { status: 'stopped' },
    });
    await pick('l').expect(200);
  });

  it('400 for a failed or empty answer, and for a message outside the pair', async () => {
    const other = randomUUID();
    await svc.savePair(conv, other, [
      answer('failed', { status: 'error', errorCode: 'PROVIDER_TIMEOUT' }),
      answer('empty', { status: 'stopped', text: '' }),
    ]);
    for (const [id, pair] of [
      ['failed', other],
      ['empty', other],
      ['u1', compareId],
      ['failed', compareId],
      ['nope', compareId],
      [undefined, compareId],
      ['a\u0000b', compareId],
    ] as const) {
      const res = await pick(id, { pair });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { messageId: 'REQUIRED' },
      });
    }
    expect(Object.values(await picked())).toEqual([null, null, null, null]);
  });

  it('of two different picks at the same time exactly one wins', async () => {
    for (let round = 0; round < 10; round++) {
      await prisma.message.updateMany({ data: { picked: null } });
      const results = await Promise.all([pick('l'), pick('r')]);
      expect(results.map((r) => r.status).toSorted((x, y) => x - y)).toEqual([
        200, 409,
      ]);
      const winner = results[0]!.status === 200 ? 'l' : 'r';
      expect(await picked()).toEqual({ l: winner === 'l', r: winner === 'r' });
    }
  });

  it('a double click on one answer is no conflict', async () => {
    const results = await Promise.all([pick('l'), pick('l')]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
  });

  it('404 for an unknown pair or conversation, malformed ids and another user', async () => {
    for (const over of [
      { pair: randomUUID() },
      { pair: 'nope' },
      { id: randomUUID() },
      { id: 'nope' },
      { cookie: cookieB },
    ]) {
      const res = await pick('l', over);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ code: 'NOT_FOUND' });
    }
    expect(await picked()).toEqual({ l: null, r: null });
  });

  it('401 without the cookie', async () => {
    const res = await pick('l', { cookie: '' });
    expect(res.status).toBe(401);
  });
});
