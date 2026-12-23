import request from 'supertest';
import type { INestApplication } from '@nestjs/common';

/** Registers an account and returns its `access_token=...` cookie. */
export async function registerUser(
  app: INestApplication,
  email: string,
): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'matkhau2026' })
    .expect(201);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('access_token='))!.split(';')[0]!;
}
