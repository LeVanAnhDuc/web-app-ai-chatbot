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
    // '1' falls out of the budget; '2' would lead the context, so it goes too.
    expect(buildContext(history, 24_000).map((m) => m.id)).toEqual(['3']);
  });

  it('keeps an older pair when the budget fits it, starting on a user turn', () => {
    const history = [
      msg('0', 'user', 'a'.repeat(5_000)),
      msg('1', 'assistant', 'b'.repeat(5_000), 'complete'),
      msg('2', 'user', 'c'.repeat(3_000)),
      msg('3', 'assistant', 'd'.repeat(3_000), 'complete'),
      msg('4', 'user', 'e'.repeat(3_000)),
    ];
    expect(buildContext(history, 24_000).map((m) => m.id)).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
    ]);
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

  it('drops a leading assistant message left by the trim, keeping the newest user turn', () => {
    const history = [
      msg('1', 'user', 'a'.repeat(10_000)),
      msg('2', 'assistant', 'b'.repeat(10_000), 'complete'),
      msg('3', 'user', 'c'.repeat(3_000)),
    ];
    // Budget fits '2' + '3' but not '1': the context would start with the
    // assistant turn, which providers such as Gemini reject.
    expect(buildContext(history, 14_000).map((m) => m.id)).toEqual(['3']);
  });

  it('drops a leading assistant message even without any trimming', () => {
    const history = [
      msg('1', 'assistant', 'orphan', 'complete'),
      msg('2', 'user', 'question'),
    ];
    expect(buildContext(history, 1_000).map((m) => m.id)).toEqual(['2']);
  });

  it('returns an empty array for an empty history', () => {
    expect(buildContext([], 100)).toEqual([]);
  });
});
