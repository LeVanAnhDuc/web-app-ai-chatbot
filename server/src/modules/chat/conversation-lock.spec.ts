import { describe, expect, it } from 'vitest';
import { ConversationLock } from './conversation-lock.js';

describe('ConversationLock', () => {
  it('grants the lock once per conversation until it is released', () => {
    const lock = new ConversationLock();
    expect(lock.tryAcquire('c1')).toBe(true);
    expect(lock.tryAcquire('c1')).toBe(false);
    lock.release('c1');
    expect(lock.tryAcquire('c1')).toBe(true);
  });

  it('keeps conversations independent', () => {
    const lock = new ConversationLock();
    expect(lock.tryAcquire('c1')).toBe(true);
    expect(lock.tryAcquire('c2')).toBe(true);
  });

  it('release of a lock that is not held is a no-op', () => {
    const lock = new ConversationLock();
    expect(() => lock.release('nope')).not.toThrow();
    expect(lock.tryAcquire('nope')).toBe(true);
  });
});
