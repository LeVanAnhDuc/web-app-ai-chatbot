import { describe, expect, it } from 'vitest';
import type { ModelMessage, UIMessage } from 'ai';
import type { AnswerPart } from './answer-parts.js';
import { buildContext, fitResults } from './context.js';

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

  describe('with tool activity', () => {
    const look = (output: string, input: unknown = {}): AnswerPart => ({
      type: 'dynamic-tool',
      toolName: 'look',
      toolCallId: 'c1',
      state: 'output-available',
      input,
      output,
    });
    const withTool = (
      id: string,
      part: AnswerPart,
      status: 'complete' | 'stopped' | 'error' = 'complete',
    ): UIMessage => ({
      ...msg(id, 'assistant', '', status),
      parts: [{ type: 'step-start' }, part],
    });

    it.each(['complete', 'stopped', 'error'] as const)(
      'keeps a %s answer without text',
      (status) => {
        const history = [
          msg('1', 'user', 'question'),
          withTool('2', look('found'), status),
          msg('3', 'user', 'follow up'),
        ];
        expect(buildContext(history, 1_000).map((m) => m.id)).toEqual([
          '1',
          '2',
          '3',
        ]);
      },
    );

    it('cuts each result to 2 000 characters and counts what is left', () => {
      const history = [
        msg('1', 'user', 'q'),
        withTool('2', look('r'.repeat(16_000))),
        msg('3', 'user', 'f'),
      ];
      // 1 + 1 + the arguments '{}' + the cut result.
      const context = buildContext(history, 2_004);
      expect(context).toHaveLength(3);
      const { output } = context[1]!.parts[1] as { output: string };
      expect(output).toHaveLength(2_000);
      expect(buildContext(history, 2_003).map((m) => m.id)).toEqual(['3']);
      // The history itself is not touched.
      expect(JSON.stringify(history[1])).toContain('r'.repeat(16_000));
    });

    it('counts the arguments', () => {
      const history = [
        msg('1', 'user', 'q'),
        withTool('2', look('', { q: 'a'.repeat(500) })),
        msg('3', 'user', 'f'),
      ];
      expect(buildContext(history, 500).map((m) => m.id)).toEqual(['3']);
    });
  });
});

describe('fitResults', () => {
  const result = (id: number, value: string): ModelMessage => ({
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: `c${id}`,
        toolName: 'look',
        output: { type: 'text', value },
      },
    ],
  });
  const results = (messages: ModelMessage[]) =>
    messages.flatMap((m) =>
      m.role === 'tool'
        ? m.content.flatMap((p) =>
            p.type === 'tool-result' && p.output.type === 'text'
              ? [{ id: p.toolCallId, length: p.output.value.length }]
              : [],
          )
        : [],
    );
  const total = (messages: ModelMessage[]) =>
    results(messages).reduce((sum, r) => sum + r.length, 0);

  it.each([2_000, 16_000])(
    'stays under 48 000 characters with 48 results of %i',
    (size) => {
      const messages = Array.from({ length: 48 }, (_, i) =>
        result(i, 'r'.repeat(size)),
      );
      const fitted = fitResults(messages, 0);
      expect(total(fitted)).toBeLessThanOrEqual(48_000);
      // Every call still has its result, and the newest ones keep the most.
      expect(results(fitted).map((r) => r.id)).toEqual(
        results(messages).map((r) => r.id),
      );
      const lengths = results(fitted).map((r) => r.length);
      expect(lengths[0]).toBeLessThan(100);
      expect(lengths[0]).toBeGreaterThan(0);
      expect(lengths.at(-1)).toBe(2_000);
    },
  );

  it('neither counts nor cuts what came before the running answer', () => {
    const messages = [
      result(0, 'o'.repeat(40_000)),
      result(1, 'n'.repeat(16_000)),
    ];
    expect(fitResults(messages, 1)).toBe(messages);
  });
});
