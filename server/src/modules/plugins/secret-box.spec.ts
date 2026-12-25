import { SecretBox } from './secret-box.js';

const key = Buffer.alloc(32, 1);
const box = new SecretBox(key);
const value = { accessToken: 'token-abc', scopes: ['read'] };

describe('SecretBox', () => {
  it('gives back what was sealed', () => {
    expect(box.open('app-1', box.seal('app-1', value))).toEqual(value);
  });

  it('seals one value differently each time', () => {
    expect(box.seal('app-1', value)).not.toBe(box.seal('app-1', value));
  });

  it('does not contain the value', () => {
    const sealed = box.seal('app-1', value);
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    const bytes = Buffer.from(sealed.slice(3), 'base64url').toString('latin1');
    expect(bytes).not.toContain('token-abc');
  });

  it('is null for another app and another key', () => {
    const sealed = box.seal('app-1', value);
    expect(box.open('app-2', sealed)).toBeNull();
    expect(new SecretBox(Buffer.alloc(32, 2)).open('app-1', sealed)).toBeNull();
  });

  it('is null for one flipped byte anywhere', () => {
    const sealed = box.seal('app-1', value);
    const bytes = Buffer.from(sealed.slice(3), 'base64url');
    // In the IV, in the tag and in the data.
    for (const at of [0, 12, bytes.length - 1]) {
      const damaged = Buffer.from(bytes);
      damaged[at] = damaged[at]! ^ 1;
      expect(
        box.open('app-1', `v1.${damaged.toString('base64url')}`),
      ).toBeNull();
    }
  });

  it('is null for text that was never sealed', () => {
    const sealed = box.seal('app-1', value);
    for (const text of [
      '',
      'v1.',
      'v1.AAAA',
      sealed.slice(3),
      'v2.' + sealed.slice(3),
    ]) {
      expect(box.open('app-1', text)).toBeNull();
    }
  });
});
