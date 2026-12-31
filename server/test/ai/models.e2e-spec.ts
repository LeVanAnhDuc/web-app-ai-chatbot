import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { MODELS } from '../../src/modules/ai/models.config.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

/** Fake keys only: the catalog is built, but no provider is ever called. */
const FAKE_KEYS = { GEMINI_API_KEY: 'fake-gemini-key-for-tests' };

async function registerCookie(app: INestApplication): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email: 'models@example.com', password: 'matkhau2026' })
    .expect(201);
  const raw = res.headers['set-cookie'] as unknown as string[];
  const access = raw.find((c) => c.startsWith('access_token='))!;
  return access.split(';')[0]!;
}

describe.skipIf(!hasDb)('GET /api/models (e2e)', () => {
  let app: INestApplication;
  let keyless: INestApplication;

  beforeAll(async () => {
    app = await createTestApp(FAKE_KEYS);
    keyless = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(app.get(PrismaService));
  });
  afterAll(async () => {
    await app.close();
    await keyless.close();
  });

  it('rejects a request without the access cookie with 401', async () => {
    const res = await request(app.getHttpServer()).get('/api/models');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
  });

  it('lists only the providers whose key is set, without provider ids or keys', async () => {
    const cookie = await registerCookie(app);
    const res = await request(app.getHttpServer())
      .get('/api/models')
      .set('Cookie', cookie)
      .expect(200);
    const models = res.body.models as Record<string, unknown>[];
    expect(models.length).toBeGreaterThan(0);
    expect(models.every((m) => m.provider === 'gemini')).toBe(true);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(
      /providerModelId|contextChars|api[-_]?key|secret|token/i,
    );
    expect(text).not.toContain(FAKE_KEYS.GEMINI_API_KEY);
    for (const m of models) {
      expect(
        Object.keys(m)
          .filter((k) => k !== 'chatOnly' && k !== 'images')
          .sort(),
      ).toEqual(['descriptionKey', 'id', 'label', 'provider']);
    }
  });

  it('returns an empty list when no provider key is set', async () => {
    await resetDb(keyless.get(PrismaService));
    const cookie = await registerCookie(keyless);
    const res = await request(keyless.getHttpServer())
      .get('/api/models')
      .set('Cookie', cookie)
      .expect(200);
    expect(res.body.models).toEqual([]);
    expect(res.body.off).toHaveLength(MODELS.length);
  });
});
