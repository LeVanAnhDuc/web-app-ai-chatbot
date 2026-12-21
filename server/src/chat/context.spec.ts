import { describe, expect, it } from 'vitest';
import type { UIMessage } from 'ai';
import { buildContext } from './context.js';

function msg(
  id: string,
  role: 'user' | 'assistant',
  text: string,
  status?: 'complete' | 'stopped' | 'error',
): UIMessage {
  return {
    id,
    role,
    parts: text ? [{ type: 'text', text }] : [],
    ...(status ? { metadata: { modelId: 'm', status } } : {}),
  };
}

describe('buildContext', () => {
  it('drops the oldest messages until the budget fits', () => {
    const history = [
      msg('1', 'user', 'a'.repeat(10_000)),
      msg('2', 'assistant', 'b'.repeat(10_000), 'complete'),
      msg('3', 'user', 'c'.repeat(10_000)),
    ];
    expect(buildContext(history, 24_000).map((m) => m.id)).toEqual(['2', '3']);
  });

  it('keeps the last message even when it alone exceeds the budget', () => {
    const history = [msg('1', 'user', 'x'.repeat(30_000))];
    expect(buildContext(history, 24_000).map((m) => m.id)).toEqual(['1']);
  });

  it('keeps everything that fits', () => {
    const history = [msg('1', 'user', 'hi'), msg('2', 'assistant', 'yo')];
    expect(buildContext(history, 100)).toHaveLength(2);
  });

  it('removes error and empty messages', () => {
    const history = [
      msg('1', 'user', 'question'),
      msg('2', 'assistant', 'partial', 'error'),
      msg('3', 'assistant', '', 'stopped'),
      msg('4', 'assistant', 'answer', 'stopped'),
      msg('5', 'user', 'follow up'),
    ];
    expect(buildContext(history, 1_000).map((m) => m.id)).toEqual([
      '1',
      '4',
      '5',
    ]);
  });

  it('returns an empty array for an empty history', () => {
    expect(buildContext([], 100)).toEqual([]);
  });
});
