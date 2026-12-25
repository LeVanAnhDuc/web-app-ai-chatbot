import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

describe.skipIf(!hasDb)('/api/settings/instructions (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;

  const PATH = '/api/settings/instructions';
  const get = (cookie: string) =>
    request(app.getHttpServer()).get(PATH).set('Cookie', cookie);
  const put = (cookie: string, body: unknown) =>
    request(app.getHttpServer())
      .put(PATH)
      .set('Cookie', cookie)
      .send(body as object);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'set-a@example.com');
    cookieB = await registerUser(app, 'set-b@example.com');
  });
  beforeEach(async () => {
    await prisma.user.updateMany({ data: { instructions: '' } });
  });
  afterAll(async () => {
    await app.close();
  });

  it('401 without the cookie', async () => {
    await request(app.getHttpServer()).get(PATH).expect(401);
    await request(app.getHttpServer())
      .put(PATH)
      .send({ instructions: 'x' })
      .expect(401);
  });

  it('defaults to an empty string', async () => {
    const res = await get(cookieA).expect(200);
    expect(res.body).toEqual({ instructions: '' });
  });

  it('stores the trimmed text, without U+0000, for its owner only', async () => {
    const res = await put(cookieA, {
      instructions: '  Trả lời\nngắn\u0000 gọn \n',
    }).expect(200);
    expect(res.body).toEqual({ instructions: 'Trả lời\nngắn gọn' });
    expect((await get(cookieA)).body).toEqual({
      instructions: 'Trả lời\nngắn gọn',
    });
    expect((await get(cookieB)).body).toEqual({ instructions: '' });
  });

  it('counts code points: 2000 emoji fit, 2001 do not', async () => {
    const text = '😀'.repeat(2000);
    const ok = await put(cookieA, { instructions: text }).expect(200);
    expect(ok.body.instructions).toBe(text);
    const long = await put(cookieA, { instructions: `${text}😀` });
    expect(long.status).toBe(400);
    expect(long.body).toEqual({
      code: 'VALIDATION_FAILED',
      fields: { instructions: 'TEXT_TOO_LONG' },
    });
    expect((await get(cookieA)).body.instructions).toBe(text);
  });

  it('saves spaces and line breaks as an empty string', async () => {
    await put(cookieA, { instructions: 'cũ' }).expect(200);
    const res = await put(cookieA, { instructions: ' \n\t \n' }).expect(200);
    expect(res.body).toEqual({ instructions: '' });
  });

  it.each([{}, { instructions: 5 }, { instructions: 'a\ud800b' }])(
    '400 for a missing, non-text or malformed value',
    async (body) => {
      const res = await put(cookieA, body);
      expect(res.status).toBe(400);
      expect(res.body.fields).toEqual({ instructions: 'REQUIRED' });
    },
  );
});
