import { describe, it, expect, vi } from 'vitest';
import type { Response } from 'express';
import type { Env } from '../../config/env.js';
import { clearAuthCookies, setAuthCookies } from './auth-cookies.js';

const baseEnv: Env = {
  NODE_ENV: 'development',
  PORT: 5400,
  DATABASE_URL: 'postgres://unused',
  CLIENT_ORIGIN: 'http://localhost:3400',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  CREDENTIALS_KEY: Buffer.alloc(32).toString('base64'),
};

function mockRes() {
  const res = { cookie: vi.fn(), clearCookie: vi.fn() };
  return { res, asResponse: res as unknown as Response };
}

describe('setAuthCookies', () => {
  it('sets httpOnly lax cookies with per-cookie path and maxAge', () => {
    const { res, asResponse } = mockRes();
    setAuthCookies(asResponse, baseEnv, 'A', 'R');
    expect(res.cookie).toHaveBeenCalledWith('access_token', 'A', {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
      maxAge: 900_000,
    });
    expect(res.cookie).toHaveBeenCalledWith('refresh_token', 'R', {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/api/auth',
      maxAge: 2_592_000_000,
    });
  });

  it('is secure in production', () => {
    const { res, asResponse } = mockRes();
    setAuthCookies(
      asResponse,
      { ...baseEnv, NODE_ENV: 'production' },
      'A',
      'R',
    );
    for (const call of res.cookie.mock.calls) {
      expect(call[2]).toMatchObject({ secure: true });
    }
  });

  it('carries COOKIE_DOMAIN on both cookies when set', () => {
    const { res, asResponse } = mockRes();
    setAuthCookies(
      asResponse,
      { ...baseEnv, COOKIE_DOMAIN: '.x.com' },
      'A',
      'R',
    );
    expect(res.cookie).toHaveBeenCalledTimes(2);
    for (const call of res.cookie.mock.calls) {
      expect(call[2]).toMatchObject({ domain: '.x.com' });
    }
  });
});

describe('clearAuthCookies', () => {
  it('clears with the same path/domain/flags as when set', () => {
    const { res, asResponse } = mockRes();
    clearAuthCookies(asResponse, {
      ...baseEnv,
      NODE_ENV: 'production',
      COOKIE_DOMAIN: '.x.com',
    });
    expect(res.clearCookie).toHaveBeenCalledWith('access_token', {
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
      domain: '.x.com',
    });
    expect(res.clearCookie).toHaveBeenCalledWith('refresh_token', {
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/api/auth',
      domain: '.x.com',
    });
  });

  it('omits domain when unset', () => {
    const { res, asResponse } = mockRes();
    clearAuthCookies(asResponse, baseEnv);
    for (const call of res.clearCookie.mock.calls) {
      expect(call[1]).not.toHaveProperty('domain');
    }
  });
});
