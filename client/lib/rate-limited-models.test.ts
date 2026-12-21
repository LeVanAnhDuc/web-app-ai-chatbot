import { beforeEach, describe, expect, it } from 'vitest';
import { clearRateLimited, isRateLimited, markRateLimited } from './rate-limited-models';

beforeEach(() => clearRateLimited());

describe('rate-limited models', () => {
  it('is limited for 60 s after being marked', () => {
    markRateLimited('m', 0);
    expect(isRateLimited('m', 0)).toBe(true);
    expect(isRateLimited('m', 59_999)).toBe(true);
    expect(isRateLimited('m', 60_000)).toBe(false);
  });

  it('is not limited when never marked, and only the marked model is', () => {
    markRateLimited('a', 0);
    expect(isRateLimited('b', 1)).toBe(false);
  });

  it('re-marking extends the window', () => {
    markRateLimited('m', 0);
    markRateLimited('m', 50_000);
    expect(isRateLimited('m', 100_000)).toBe(true);
  });
});
