import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goToAppLogin, loginDomain } from './appLogin';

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
    expect(loginDomain(url)).toBeNull();
  });

  it.each([
    ['https://auth.example/authorize', 'auth.example'],
    ['https://auth.example:8443/', 'auth.example:8443'],
    ['https://google.com@evil.example/', 'evil.example'],
    ['https://evil.example\\@google.com/', 'evil.example'],
    ['https://gооgle.com/', 'xn--ggle-55da.com'],
    // Relative to a page on https, so it must not be followed as it is written.
    ['https:evil.example/a', 'evil.example'],
  ])('%s shows the domain it goes to', (url, domain) => {
    expect(loginDomain(url)).toBe(domain);
    expect(goToAppLogin(url)).toBe(true);
    expect(new URL(assign.mock.calls[0][0] as string, 'https://this.app/x').host).toBe(domain);
  });
});
