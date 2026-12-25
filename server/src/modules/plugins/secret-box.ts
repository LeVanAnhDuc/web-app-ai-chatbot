import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1.';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Encrypts what an app's login leaves behind (tokens, the registered client, a
 * code verifier) before it is stored. Each value is bound to its app, so a row
 * copied to another app cannot be read.
 */
export class SecretBox {
  constructor(private readonly key: Buffer) {}

  /** `v1.` + base64url(iv | tag | data) of the value as JSON. */
  seal(pluginId: string, value: unknown): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    cipher.setAAD(Buffer.from(pluginId));
    const data = Buffer.concat([
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
    ]);
    const sealed = Buffer.concat([iv, cipher.getAuthTag(), data]);
    return VERSION + sealed.toString('base64url');
  }

  /**
   * Null for another key, another app or a damaged value: the app has then lost
   * its connection, which is not a server error.
   */
  open<T>(pluginId: string, sealed: string): T | null {
    if (!sealed.startsWith(VERSION)) return null;
    const bytes = Buffer.from(sealed.slice(VERSION.length), 'base64url');
    try {
      const decipher = createDecipheriv(
        ALGORITHM,
        this.key,
        bytes.subarray(0, IV_BYTES),
        // Without it a shortened tag would be accepted.
        { authTagLength: TAG_BYTES },
      );
      decipher.setAAD(Buffer.from(pluginId));
      decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
      const data = Buffer.concat([
        decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
        decipher.final(),
      ]);
      return JSON.parse(data.toString('utf8')) as T;
    } catch {
      return null;
    }
  }
}
