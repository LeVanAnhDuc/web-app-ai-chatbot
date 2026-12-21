import type { CookieOptions, Response } from 'express';
import type { Env } from '../config/env.js';
import { ACCESS_TTL_SECONDS, REFRESH_TTL_SECONDS } from './token.service.js';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
/** The refresh cookie is only sent to auth endpoints. */
export const REFRESH_COOKIE_PATH = '/api/auth';

function base(env: Env, path: string): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function setAuthCookies(
  res: Response,
  env: Env,
  access: string,
  refresh: string,
): void {
  res.cookie(ACCESS_COOKIE, access, {
    ...base(env, '/'),
    maxAge: ACCESS_TTL_SECONDS * 1000,
  });
  res.cookie(REFRESH_COOKIE, refresh, {
    ...base(env, REFRESH_COOKIE_PATH),
    maxAge: REFRESH_TTL_SECONDS * 1000,
  });
}

/** Express' clearCookie sets an expired date; path/domain must match the set. */
export function clearAuthCookies(res: Response, env: Env): void {
  res.clearCookie(ACCESS_COOKIE, base(env, '/'));
  res.clearCookie(REFRESH_COOKIE, base(env, REFRESH_COOKIE_PATH));
}
