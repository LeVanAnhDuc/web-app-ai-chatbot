import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const KEY = Buffer.alloc(32, 7).toString('base64');
const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  CLIENT_ORIGIN: 'http://localhost:3400',
  JWT_ACCESS_SECRET: A,
  JWT_REFRESH_SECRET: B,
  CREDENTIALS_KEY: KEY,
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
      /DATABASE_URL[\s\S]*CLIENT_ORIGIN[\s\S]*JWT_ACCESS_SECRET[\s\S]*JWT_REFRESH_SECRET[\s\S]*CREDENTIALS_KEY/,
    );
  });

  it('defaults PORT to 5400 and NODE_ENV to development', () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(5400);
    expect(env.NODE_ENV).toBe('development');
    expect(env.COOKIE_DOMAIN).toBeUndefined();
  });

  it('throws naming a missing CREDENTIALS_KEY', () => {
    const { CREDENTIALS_KEY: _omit, ...rest } = valid;
    expect(() => loadEnv(rest)).toThrow(/CREDENTIALS_KEY is required/);
  });

  it.each([
    ['not base64', `${'!'.repeat(43)}=`],
    ['31 bytes', Buffer.alloc(31, 7).toString('base64')],
    ['33 bytes', Buffer.alloc(33, 7).toString('base64')],
  ])('rejects a CREDENTIALS_KEY that is %s, without the value', (_, value) => {
    let message = '';
    try {
      loadEnv({ ...valid, CREDENTIALS_KEY: value });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('CREDENTIALS_KEY must be 32 bytes in base64');
    expect(message).not.toContain(value);
  });

  it('accepts a CREDENTIALS_KEY of 32 bytes', () => {
    expect(loadEnv(valid).CREDENTIALS_KEY).toBe(KEY);
  });

  it('accepts both Cloudflare values, or neither', () => {
    const cloudflare = {
      CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef'.repeat(2),
      CLOUDFLARE_API_TOKEN: 't',
    };
    expect(loadEnv({ ...valid, ...cloudflare })).toMatchObject(cloudflare);
    const blank = { CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_API_TOKEN: ' ' };
    expect(loadEnv({ ...valid, ...blank })).not.toHaveProperty(
      'CLOUDFLARE_API_TOKEN',
    );
  });

  it.each([
    [{ CLOUDFLARE_API_TOKEN: 't' }, /must be set together/],
    [{ CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) }, /must be set together/],
    [
      { CLOUDFLARE_ACCOUNT_ID: '../x', CLOUDFLARE_API_TOKEN: 't' },
      /32 hexadecimal/,
    ],
  ])('rejects half or malformed Cloudflare settings', (part, message) => {
    expect(() => loadEnv({ ...valid, ...part })).toThrow(message);
  });

  it('rejects an invalid PORT', () => {
    expect(() => loadEnv({ ...valid, PORT: 'abc' })).toThrow(/PORT/);
  });
});
