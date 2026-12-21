import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/** argon2id with the library defaults (ADR-0003). */
@Injectable()
export class PasswordHasher {
  // Computed once at startup so unknown-email logins cost the same as real ones.
  private readonly dummyHash: Promise<string> = argon2.hash(
    'dummy-password-never-matches',
    { type: argon2.argon2id },
  );

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      // Malformed digest: treat as a mismatch, never leak it as a 500.
      return false;
    }
  }

  /** Burns the same CPU as a real verify; always false. */
  async verifyAgainstDummy(plain: string): Promise<false> {
    await this.verify(await this.dummyHash, plain);
    return false;
  }
}
