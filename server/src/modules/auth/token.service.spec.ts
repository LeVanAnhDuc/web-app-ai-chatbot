import { describe, it, expect } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../../config/env.js';
import { TokenService } from './token.service.js';

const env: Env = {
  NODE_ENV: 'test',
  PORT: 5400,
  DATABASE_URL: 'postgres://unused',
  CLIENT_ORIGIN: 'http://localhost:3400',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  CREDENTIALS_KEY: Buffer.alloc(32).toString('base64'),
};

const jwt = new JwtService();
const tokens = new TokenService(jwt, env);
const past = () => Math.floor(Date.now() / 1000) - 10;

describe('TokenService', () => {
  it('round-trips an access token', async () => {
    const t = await tokens.signAccess('u1');
    expect(await tokens.verifyAccess(t)).toEqual({ userId: 'u1' });
  });

  it('round-trips a refresh token', async () => {
    const t = await tokens.signRefresh('u1');
    expect(await tokens.verifyRefresh(t)).toEqual({ userId: 'u1' });
  });

  it('a refresh token never acts as an access token and vice versa (invariant #13)', async () => {
    const access = await tokens.signAccess('u1');
    const refresh = await tokens.signRefresh('u1');
    expect(await tokens.verifyAccess(refresh)).toBeNull();
    expect(await tokens.verifyRefresh(access)).toBeNull();
  });

  it('rejects a refresh-typed token even when signed with the access secret', async () => {
    const t = await jwt.signAsync(
      { sub: 'u1', typ: 'refresh' },
      { secret: env.JWT_ACCESS_SECRET, expiresIn: 60, algorithm: 'HS256' },
    );
    expect(await tokens.verifyAccess(t)).toBeNull();
  });

  it('rejects expired tokens', async () => {
    const access = await jwt.signAsync(
      { sub: 'u1', exp: past() },
      { secret: env.JWT_ACCESS_SECRET },
    );
    const refresh = await jwt.signAsync(
      { sub: 'u1', typ: 'refresh', exp: past() },
      { secret: env.JWT_REFRESH_SECRET },
    );
    expect(await tokens.verifyAccess(access)).toBeNull();
    expect(await tokens.verifyRefresh(refresh)).toBeNull();
  });

  it('rejects tokens signed with another secret', async () => {
    const access = await jwt.signAsync(
      { sub: 'u1' },
      { secret: 'c'.repeat(40), expiresIn: 60 },
    );
    const refresh = await jwt.signAsync(
      { sub: 'u1', typ: 'refresh' },
      { secret: 'c'.repeat(40), expiresIn: 60 },
    );
    expect(await tokens.verifyAccess(access)).toBeNull();
    expect(await tokens.verifyRefresh(refresh)).toBeNull();
  });

  it('rejects a token signed with the right secret but another algorithm (HS512)', async () => {
    const access = await jwt.signAsync(
      { sub: 'u1' },
      { secret: env.JWT_ACCESS_SECRET, expiresIn: 60, algorithm: 'HS512' },
    );
    const refresh = await jwt.signAsync(
      { sub: 'u1', typ: 'refresh' },
      { secret: env.JWT_REFRESH_SECRET, expiresIn: 60, algorithm: 'HS512' },
    );
    expect(await tokens.verifyAccess(access)).toBeNull();
    expect(await tokens.verifyRefresh(refresh)).toBeNull();
  });

  it('returns null for garbage and for tokens without a subject', async () => {
    expect(await tokens.verifyAccess('not-a-jwt')).toBeNull();
    expect(await tokens.verifyRefresh('')).toBeNull();
    const noSub = await jwt.signAsync(
      {},
      { secret: env.JWT_ACCESS_SECRET, expiresIn: 60 },
    );
    expect(await tokens.verifyAccess(noSub)).toBeNull();
  });
});
