import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Response } from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { loadEnv } from '../../src/config/env.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const PASSWORD = 'matkhau2026';
const env = hasDb
  ? loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: process.env.DATABASE_URL_TEST,
      CREDENTIALS_KEY: Buffer.alloc(32, 1).toString('base64'),
    })
  : undefined;
const jwt = new JwtService();
const nowSec = () => Math.floor(Date.now() / 1000);

/** Raw Set-Cookie strings of the response, keyed by cookie name (last wins). */
function setCookies(res: Response): Record<string, string> {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const out: Record<string, string> = {};
  for (const line of raw ?? []) out[line.split('=')[0]!] = line;
  return out;
}

function cookieValue(raw: string | undefined): string {
  return raw ? raw.split(';')[0]!.slice(raw.indexOf('=') + 1) : '';
}

/** Express 5 clears with a past Expires (not Max-Age=0); accept either. */
function expectCleared(raw: string | undefined, path: string): void {
  expect(raw).toBeDefined();
  expect(raw).toMatch(/^[a-z_]+=;/);
  expect(raw).toContain(`Path=${path}`);
  const expires = /Expires=([^;]+)/i.exec(raw!)?.[1];
  const expired = expires ? Date.parse(expires) < Date.now() : false;
  expect(expired || /Max-Age=0/i.test(raw!)).toBe(true);
}

function cookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

/**
 * Fresh app + clean DB per describe: throttle counters live in the app
 * instance, so a describe never inherits another one's request count.
 */
function useApp() {
  const ctx = {} as { app: INestApplication; prisma: PrismaService };
  beforeAll(async () => {
    ctx.app = await createTestApp();
    ctx.prisma = ctx.app.get(PrismaService);
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
  });
  afterAll(async () => {
    await ctx.app.close();
  });
  return {
    http: () => request(ctx.app.getHttpServer()),
    prisma: () => ctx.prisma,
  };
}

type Http = ReturnType<typeof useApp>['http'];

async function register(http: Http, email = 'minh@example.com') {
  const res = await http()
    .post('/api/auth/register')
    .send({ email, password: PASSWORD })
    .expect(201);
  const cookies = setCookies(res);
  return {
    id: res.body.user.id as string,
    access: cookieValue(cookies.access_token),
    refresh: cookieValue(cookies.refresh_token),
  };
}

describe.skipIf(!hasDb)('register (e2e)', () => {
  const { http } = useApp();

  it('creates the user, normalizes the email and sets both cookies', async () => {
    const res = await http()
      .post('/api/auth/register')
      .send({ email: ' Minh.Tran@Outlook.com ', password: PASSWORD })
      .expect(201);
    expect(res.body).toEqual({
      user: {
        id: expect.any(String),
        email: 'minh.tran@outlook.com',
        role: 'user',
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    const cookies = setCookies(res);
    expect(cookies.access_token).toContain('HttpOnly');
    expect(cookies.access_token).toContain('Path=/;');
    expect(cookies.access_token).toContain('SameSite=Lax');
    expect(cookies.refresh_token).toContain('HttpOnly');
    expect(cookies.refresh_token).toContain('Path=/api/auth');
    expect(cookies.refresh_token).toContain('SameSite=Lax');
  });

  it('409 AUTH_EMAIL_TAKEN for the same email (any case)', async () => {
    await register(http, 'dup@example.com');
    const res = await http()
      .post('/api/auth/register')
      .send({ email: 'DUP@example.com', password: PASSWORD })
      .expect(409);
    expect(res.body).toEqual({ code: 'AUTH_EMAIL_TAKEN' });
  });

  it('400 PASSWORD_TOO_SHORT', async () => {
    const res = await http()
      .post('/api/auth/register')
      .send({ email: 'a@example.com', password: 'abc' })
      .expect(400);
    expect(res.body).toEqual({
      code: 'VALIDATION_FAILED',
      fields: { password: 'PASSWORD_TOO_SHORT' },
    });
  });

  it('400 for a bad email and for missing fields', async () => {
    const bad = await http()
      .post('/api/auth/register')
      .send({ email: 'nope', password: PASSWORD })
      .expect(400);
    expect(bad.body.fields).toEqual({ email: 'EMAIL_INVALID' });
    const empty = await http().post('/api/auth/register').send({}).expect(400);
    expect(empty.body.fields).toEqual({
      email: 'REQUIRED',
      password: 'REQUIRED',
    });
  });

  it('rejects a 10 000-char password before hashing (< 200 ms)', async () => {
    const started = Date.now();
    const res = await http()
      .post('/api/auth/register')
      .send({ email: 'long@example.com', password: 'a1'.repeat(5000) })
      .expect(400);
    expect(Date.now() - started).toBeLessThan(200);
    expect(res.body.fields).toEqual({ password: 'PASSWORD_TOO_LONG' });
  });
});

describe.skipIf(!hasDb)('login (e2e)', () => {
  const { http } = useApp();

  it('accepts a differently-cased, padded email', async () => {
    await register(http, 'minh.tran@outlook.com');
    const res = await http()
      .post('/api/auth/login')
      .send({ email: '  MINH.TRAN@outlook.com ', password: PASSWORD })
      .expect(200);
    expect(res.body.user.email).toBe('minh.tran@outlook.com');
    expect(res.body.user.role).toBe('user');
    expect(setCookies(res).access_token).toBeDefined();
    expect(setCookies(res).refresh_token).toBeDefined();
  });

  it('wrong password and unknown email give identical 401 bodies', async () => {
    await register(http, 'known@example.com');
    const wrong = await http()
      .post('/api/auth/login')
      .send({ email: 'known@example.com', password: 'sai-mat-khau1' })
      .expect(401);
    const unknown = await http()
      .post('/api/auth/login')
      .send({ email: 'ghost@example.com', password: PASSWORD })
      .expect(401);
    expect(wrong.body).toEqual({ code: 'AUTH_INVALID_CREDENTIALS' });
    expect(unknown.body).toEqual(wrong.body);
  });

  it('only requires a non-empty password of at most 128 chars', async () => {
    const weak = await http()
      .post('/api/auth/login')
      .send({ email: 'known@example.com', password: 'abc' })
      .expect(401);
    expect(weak.body).toEqual({ code: 'AUTH_INVALID_CREDENTIALS' });
    const empty = await http()
      .post('/api/auth/login')
      .send({ email: 'known@example.com', password: '' })
      .expect(400);
    expect(empty.body.fields).toEqual({ password: 'REQUIRED' });
    const long = await http()
      .post('/api/auth/login')
      .send({ email: 'known@example.com', password: 'x'.repeat(129) })
      .expect(400);
    expect(long.body.fields).toEqual({ password: 'PASSWORD_TOO_LONG' });
  });
});

describe.skipIf(!hasDb)('me (e2e)', () => {
  const { http, prisma } = useApp();

  it('200 with the access cookie', async () => {
    const { id, access } = await register(http);
    const res = await http()
      .get('/api/auth/me')
      .set('Cookie', cookieHeader({ access_token: access }))
      .expect(200);
    expect(res.body).toEqual({
      user: { id, email: 'minh@example.com', role: 'user' },
    });
  });

  // The role is read from the row, not from the token.
  it('reports a role granted after the cookie was issued', async () => {
    const { id, access } = await register(http);
    await prisma()
      .$executeRaw`UPDATE "User" SET role = 'admin' WHERE id = ${id}::uuid`;
    const res = await http()
      .get('/api/auth/me')
      .set('Cookie', cookieHeader({ access_token: access }))
      .expect(200);
    expect(res.body.user.role).toBe('admin');
  });

  it('401 UNAUTHENTICATED without a cookie', async () => {
    const res = await http().get('/api/auth/me').expect(401);
    expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
  });

  it('401 when the refresh token is placed in access_token', async () => {
    const { refresh } = await register(http);
    const res = await http()
      .get('/api/auth/me')
      .set('Cookie', cookieHeader({ access_token: refresh }))
      .expect(401);
    expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
  });

  it('401 for a still-valid access token of a deleted user', async () => {
    const { id, access } = await register(http);
    await prisma().user.delete({ where: { id } });
    const res = await http()
      .get('/api/auth/me')
      .set('Cookie', cookieHeader({ access_token: access }))
      .expect(401);
    expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
  });
});

describe.skipIf(!hasDb)('refresh (e2e)', () => {
  const { http, prisma } = useApp();

  it('slides the session: expired access -> 401, refresh -> new cookies -> me 200', async () => {
    const { id, refresh } = await register(http);
    const expiredAccess = await jwt.signAsync(
      { sub: id, exp: nowSec() - 10 },
      { secret: env!.JWT_ACCESS_SECRET, algorithm: 'HS256' },
    );
    const expiredRes = await http()
      .get('/api/auth/me')
      .set('Cookie', cookieHeader({ access_token: expiredAccess }))
      .expect(401);
    expect(expiredRes.body).toEqual({ code: 'UNAUTHENTICATED' });

    const res = await http()
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader({ refresh_token: refresh }))
      .expect(200);
    expect(res.body.user.id).toBe(id);
    expect(res.body.user.role).toBe('user');
    const cookies = setCookies(res);
    expect(cookies.access_token).toContain('HttpOnly');
    expect(cookies.refresh_token).toContain('Path=/api/auth');
    expect(cookies.refresh_token).toMatch(/Max-Age=2592000/);
    expect(cookieValue(cookies.refresh_token)).not.toBe('');

    await http()
      .get('/api/auth/me')
      .set(
        'Cookie',
        cookieHeader({ access_token: cookieValue(cookies.access_token) }),
      )
      .expect(200);
  });

  it('401 AUTH_REFRESH_INVALID when an access token is sent as refresh_token', async () => {
    const { access } = await register(http);
    const res = await http()
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader({ refresh_token: access }))
      .expect(401);
    expect(res.body).toEqual({ code: 'AUTH_REFRESH_INVALID' });
  });

  it('401 and clears both cookies for an expired or missing refresh token', async () => {
    const { id } = await register(http);
    const expired = await jwt.signAsync(
      { sub: id, typ: 'refresh', exp: nowSec() - 10 },
      { secret: env!.JWT_REFRESH_SECRET, algorithm: 'HS256' },
    );
    const res = await http()
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader({ refresh_token: expired }))
      .expect(401);
    expect(res.body).toEqual({ code: 'AUTH_REFRESH_INVALID' });
    const cookies = setCookies(res);
    expectCleared(cookies.access_token, '/');
    expectCleared(cookies.refresh_token, '/api/auth');

    const none = await http().post('/api/auth/refresh').expect(401);
    expect(none.body).toEqual({ code: 'AUTH_REFRESH_INVALID' });
  });

  it('401 AUTH_REFRESH_INVALID and cleared cookies for a deleted user', async () => {
    const { id, refresh } = await register(http);
    await prisma().user.delete({ where: { id } });
    const res = await http()
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader({ refresh_token: refresh }))
      .expect(401);
    expect(res.body).toEqual({ code: 'AUTH_REFRESH_INVALID' });
    const cookies = setCookies(res);
    expectCleared(cookies.access_token, '/');
    expectCleared(cookies.refresh_token, '/api/auth');
  });
});

describe.skipIf(!hasDb)('logout (e2e)', () => {
  const { http } = useApp();

  it('204 and clears both cookies', async () => {
    const { access, refresh } = await register(http);
    const res = await http()
      .post('/api/auth/logout')
      .set(
        'Cookie',
        cookieHeader({ access_token: access, refresh_token: refresh }),
      )
      .expect(204);
    const cookies = setCookies(res);
    expectCleared(cookies.access_token, '/');
    expectCleared(cookies.refresh_token, '/api/auth');
  });

  it('204 even with no cookies', async () => {
    const res = await http().post('/api/auth/logout').expect(204);
    expectCleared(setCookies(res).access_token, '/');
    expectCleared(setCookies(res).refresh_token, '/api/auth');
  });
});

describe.skipIf(!hasDb)('request guard / login CSRF (e2e)', () => {
  const { http } = useApp();
  const login = () => http().post('/api/auth/login');

  it('rejects a form-urlencoded login with 400 and no Set-Cookie', async () => {
    await register(http, 'csrf@example.com');
    const res = await http()
      .post('/api/auth/login')
      .type('form')
      .send({ email: 'csrf@example.com', password: PASSWORD })
      .expect(400);
    expect(res.body).toEqual({ code: 'VALIDATION_FAILED' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('rejects a text/plain login with 400', async () => {
    await register(http, 'csrf2@example.com');
    const res = await login()
      .set('Content-Type', 'text/plain')
      .send(JSON.stringify({ email: 'csrf2@example.com', password: PASSWORD }))
      .expect(400);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('403 FORBIDDEN_ORIGIN for a foreign Origin, even with a JSON body', async () => {
    const res = await login()
      .set('Origin', 'https://evil.com')
      .send({ email: 'x@example.com', password: PASSWORD })
      .expect(403);
    expect(res.body).toEqual({ code: 'FORBIDDEN_ORIGIN' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('allows the client Origin and requests without Origin', async () => {
    await register(http, 'ok@example.com');
    await login()
      .set('Origin', env!.CLIENT_ORIGIN)
      .send({ email: 'ok@example.com', password: PASSWORD })
      .expect(200);
    await login()
      .send({ email: 'ok@example.com', password: PASSWORD })
      .expect(200);
  });

  it('does not check Origin on GET (server-side /me calls)', async () => {
    await http()
      .get('/api/auth/me')
      .set('Origin', 'https://evil.com')
      .expect(401);
  });
});

describe.skipIf(!hasDb)('auth rate limit (e2e)', () => {
  const { http } = useApp();

  it('the 11th login within a minute is 429 RATE_LIMITED with retryAfterSeconds', async () => {
    const send = () =>
      http()
        .post('/api/auth/login')
        .send({ email: 'rate@example.com', password: PASSWORD });
    for (let i = 0; i < 10; i++) {
      expect((await send()).status).toBe(401);
    }
    const res = await send();
    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      code: 'RATE_LIMITED',
      retryAfterSeconds: expect.any(Number),
    });
    expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('does not throttle logout', async () => {
    for (let i = 0; i < 12; i++) {
      await http().post('/api/auth/logout').expect(204);
    }
  });
});
