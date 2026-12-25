import { describe, expect, it } from 'vitest';
import { estimateTokens } from './estimate.js';

describe('estimateTokens', () => {
  it.each([
    ['', 0],
    ['abc', 1],
    ['abcd', 2],
    // Code points, not UTF-16 units.
    ['👍👍👍', 1],
  ])('%j -> %i', (text, tokens) => {
    expect(estimateTokens(text)).toBe(tokens);
  });
});
