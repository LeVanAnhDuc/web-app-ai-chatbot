import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  CLIENT_ORIGIN: 'http://localhost:3400',
  JWT_ACCESS_SECRET: A,
  JWT_REFRESH_SECRET: B,
};

describe('loadEnv', () => {
  it('throws naming a missing JWT_ACCESS_SECRET', () => {
    const { JWT_ACCESS_SECRET: _omit, ...rest } = valid;
    expect(() => loadEnv(rest)).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('rejects a secret shorter than 32 chars', () => {
    expect(() =>
      loadEnv({ ...valid, JWT_ACCESS_SECRET: 'short-one!' }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('rejects equal access and refresh secrets', () => {
    expect(() => loadEnv({ ...valid, JWT_REFRESH_SECRET: A })).toThrow(
      /different/i,
    );
  });

  it('lists every problem at once', () => {
    expect(() => loadEnv({})).toThrow(
      /DATABASE_URL[\s\S]*CLIENT_ORIGIN[\s\S]*JWT_ACCESS_SECRET[\s\S]*JWT_REFRESH_SECRET/,
    );
  });

  it('defaults PORT to 5400 and NODE_ENV to development', () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(5400);
    expect(env.NODE_ENV).toBe('development');
    expect(env.COOKIE_DOMAIN).toBeUndefined();
  });

  it('rejects an invalid PORT', () => {
    expect(() => loadEnv({ ...valid, PORT: 'abc' })).toThrow(/PORT/);
  });
});
