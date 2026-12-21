import { describe, expect, it } from 'vitest';
import { ERROR_CODES, FIELD_ERROR_CODES } from '@ai-chatbot/shared';
import vi from '../messages/vi.json';
import { errorKey } from './error-message';

function lookup(key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], vi);
}

describe('errorKey', () => {
  it.each([...ERROR_CODES, ...FIELD_ERROR_CODES])('%s maps to a key that exists in vi.json', (code) => {
    const key = errorKey(code);
    expect(key.startsWith('errors.')).toBe(true);
    expect(typeof lookup(key)).toBe('string');
    expect((lookup(key) as string).length).toBeGreaterThan(0);
  });
});
