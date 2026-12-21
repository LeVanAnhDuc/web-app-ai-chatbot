import { describe, expect, it, vi } from 'vitest';
import { registerChatStop, stopChat } from './chat-stops';

describe('chat stop registry', () => {
  it('awaits the registered stop for that conversation only', async () => {
    let done = false;
    const stop = vi.fn(async () => {
      await Promise.resolve();
      done = true;
    });
    const other = vi.fn();
    const off = registerChatStop('a', stop);
    registerChatStop('b', other);
    await stopChat('a');
    expect(done).toBe(true);
    expect(other).not.toHaveBeenCalled();
    off();
  });

  it('is a no-op for a conversation that is not open, and after unregistering', async () => {
    await expect(stopChat('nope')).resolves.toBeUndefined();
    const stop = vi.fn();
    registerChatStop('c', stop)();
    await stopChat('c');
    expect(stop).not.toHaveBeenCalled();
  });

  it('an old unregister does not remove a newer registration', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = registerChatStop('d', first);
    registerChatStop('d', second);
    offFirst();
    await stopChat('d');
    expect(second).toHaveBeenCalledTimes(1);
  });
});
