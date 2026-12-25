import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goToAppLogin } from './appLogin';

const assign = vi.fn();
beforeEach(() => {
  assign.mockReset();
  vi.stubGlobal('location', { assign });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('goToAppLogin', () => {
  it.each([
    'https://auth.example/authorize?state=s',
    'http://localhost:9000/authorize',
    'http://127.0.0.1:9000/authorize',
    'http://[::1]:9000/authorize',
  ])('opens %s', (url) => {
    expect(goToAppLogin(url)).toBe(true);
    expect(assign).toHaveBeenCalledWith(url);
  });

  it('follows http on this machine only outside production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(goToAppLogin('http://localhost:9000/authorize')).toBe(false);
    expect(goToAppLogin('http://127.0.0.1:9000/authorize')).toBe(false);
    expect(goToAppLogin('http://[::1]:9000/authorize')).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    expect(goToAppLogin('https://auth.example/authorize')).toBe(true);
  });

  it.each([
    'http://auth.example/authorize',
    'http://localhost.evil.example/',
    'javascript:alert(1)',
    'data:text/html,x',
    '/plugins',
    '',
  ])('refuses %s', (url) => {
    expect(goToAppLogin(url)).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });
});
