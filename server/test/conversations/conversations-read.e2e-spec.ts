import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const CONV = '11111111-1111-4111-8111-111111111111';

async function register(app: INestApplication, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'matkhau2026' })
    .expect(201);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('access_token='))!.split(';')[0]!;
}

describe.skipIf(!hasDb)('GET /api/conversations/:id (e2e)', () => {
  let app: INestApplication;
  let cookieA: string;
  let cookieB: string;

  beforeAll(async () => {
    app = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(app.get(PrismaService));
    cookieA = await register(app, 'a@example.com');
    cookieB = await register(app, 'b@example.com');
    const prisma = app.get(PrismaService);
    const owner = await prisma.user.findUniqueOrThrow({
      where: { email: 'a@example.com' },
    });
    const svc = app.get(ConversationsService);
    await prisma.conversation.create({
      data: {
        id: CONV,
        userId: owner.id,
        title: 'Tieu de',
        lastMessageAt: new Date(),
      },
    });
    await svc.saveUserMessage(CONV, { id: 'u1', text: 'hello' });
    await svc.saveAssistant(CONV, {
      id: 'a1',
      text: 'hi there',
      modelId: 'm',
      status: 'complete',
    });
  });
  afterAll(async () => {
    await app.close();
  });

  it('401 without the cookie', async () => {
    const res = await request(app.getHttpServer()).get(
      `/api/conversations/${CONV}`,
    );
    expect(res.status).toBe(401);
  });

  it('returns the conversation and messages to its owner, without seq', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/conversations/${CONV}`)
      .set('Cookie', cookieA)
      .expect(200);
    expect(res.body.conversation).toMatchObject({ id: CONV, title: 'Tieu de' });
    expect(res.body.messages.map((m: { id: string }) => m.id)).toEqual([
      'u1',
      'a1',
    ]);
    expect(res.body.olderCursor).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain('seq');
  });

  it("404 NOT_FOUND when reading another user's conversation", async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/conversations/${CONV}`)
      .set('Cookie', cookieB);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND' });
  });

  it('404 NOT_FOUND for an unknown uuid', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/conversations/22222222-2222-4222-8222-222222222222')
      .set('Cookie', cookieA);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND' });
  });

  it('404 NOT_FOUND (not 500) for a malformed id', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/conversations/not-a-uuid')
      .set('Cookie', cookieA);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND' });
  });
});
