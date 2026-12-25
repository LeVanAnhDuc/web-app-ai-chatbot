import { describe, expect, it } from 'vitest';
import {
  declineOpen,
  hasTools,
  shrinkResults,
  toStreamPart,
  withoutProviderData,
} from './answer-parts.js';
import type { AnswerPart, ToolPart } from './answer-parts.js';

const google = { google: { thoughtSignature: 'sig' } };
const found = (output: unknown): AnswerPart => ({
  type: 'dynamic-tool',
  toolName: 'look',
  toolCallId: 'c1',
  toolMetadata: { plugin: 'Wiki' },
  state: 'output-available',
  input: { q: 'a' },
  output,
  callProviderMetadata: google,
  resultProviderMetadata: google,
});
const failed = (errorText: string): AnswerPart => ({
  type: 'dynamic-tool',
  toolName: 'look',
  toolCallId: 'c1',
  state: 'output-error',
  input: {},
  errorText,
});
const text: AnswerPart = { type: 'text', text: 'x'.repeat(50) };

describe('hasTools', () => {
  it('is true only with a tool part', () => {
    expect(hasTools([{ type: 'step-start' }, text])).toBe(false);
    expect(hasTools([text, failed('no')])).toBe(true);
  });
});

describe('withoutProviderData', () => {
  it('takes the provider data out and keeps the rest', () => {
    const parts = [text, found('ok')];
    const out = withoutProviderData(parts);
    expect(JSON.stringify(out)).not.toContain('sig');
    expect(out[1]).toMatchObject({
      toolMetadata: { plugin: 'Wiki' },
      input: { q: 'a' },
      output: 'ok',
    });
    expect(out[0]).toBe(text);
    // The stored parts still have it.
    expect(JSON.stringify(parts)).toContain('sig');
  });
});

describe('what only the server needs to know of a tool', () => {
  it('reaches the browser neither in a page nor in a stream', () => {
    const { toolMetadata, ...rest } = found('ok') as ToolPart;
    const part = {
      ...rest,
      toolMetadata: { ...toolMetadata, writesAsk: true },
    } as ToolPart;
    expect(withoutProviderData([part])).toMatchObject([{ toolMetadata }]);
    expect(JSON.stringify(withoutProviderData([part]))).not.toContain('Ask');
    expect(toStreamPart(part)).toMatchObject({ toolMetadata });
    expect(JSON.stringify(toStreamPart(part))).not.toContain('Ask');
    expect(part.toolMetadata).toHaveProperty('writesAsk');
  });
});

describe('shrinkResults', () => {
  const outputOf = (part: AnswerPart | undefined) =>
    (part as { output: string }).output;

  it('cuts a long result and says so', () => {
    const [part] = shrinkResults([found('y'.repeat(300))], 100);
    expect(outputOf(part)).toHaveLength(100);
    expect(outputOf(part)).toContain('[cut');
    expect(part).toMatchObject({ callProviderMetadata: google });
  });

  it('cuts a long error and a long JSON result', () => {
    const [error, json] = shrinkResults(
      [failed('e'.repeat(300)), found({ rows: 'z'.repeat(300) })],
      100,
    );
    expect((error as { errorText: string }).errorText).toHaveLength(100);
    expect(outputOf(json)).toHaveLength(100);
  });

  it('leaves everything that fits, and every text, as it is', () => {
    const parts = [text, found('y'.repeat(20)), found({ a: 1 })];
    expect(shrinkResults(parts, 20)).toEqual(parts);
  });

  it('never leaves half of a surrogate pair', () => {
    for (const max of [99, 100]) {
      const [part] = shrinkResults([found('👍'.repeat(200))], max);
      expect(outputOf(part).isWellFormed()).toBe(true);
    }
  });
});

describe('declineOpen', () => {
  it('declines what waits and leaves the rest and the original alone', () => {
    const waiting: AnswerPart = {
      type: 'dynamic-tool',
      toolName: 'send',
      toolCallId: 'c2',
      toolMetadata: { plugin: 'Wiki', outcome: 'waiting' },
      state: 'input-available',
      input: { q: 'a' },
      callProviderMetadata: google,
    };
    const parts = [text, found('ok'), failed('no'), waiting];
    const out = declineOpen(parts);
    expect(out.slice(0, 3)).toEqual(parts.slice(0, 3));
    expect(out[3]).toEqual({
      ...waiting,
      toolMetadata: { plugin: 'Wiki', outcome: 'denied' },
      state: 'output-error',
      errorText: 'The user declined this call, so nothing was done.',
    });
    expect(waiting.state).toBe('input-available');
  });
});
