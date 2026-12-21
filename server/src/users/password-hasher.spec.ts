import { describe, expect, it } from 'vitest';
import { PasswordHasher } from './password-hasher.js';

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('hashes with argon2id and verifies the right password', async () => {
    const hash = await hasher.hash('matkhau2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).not.toContain('matkhau2026');
    expect(await hasher.verify(hash, 'matkhau2026')).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hasher.hash('matkhau2026');
    expect(await hasher.verify(hash, 'sai-mat-khau')).toBe(false);
  });

  it('returns false for a malformed hash instead of throwing', async () => {
    expect(await hasher.verify('not-a-hash', 'matkhau2026')).toBe(false);
  });

  it('verifyAgainstDummy always resolves false', async () => {
    expect(await hasher.verifyAgainstDummy('matkhau2026')).toBe(false);
  });
});
