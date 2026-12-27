import { describe, expect, it } from 'vitest';
import { FALLBACK_ORDER, MODELS } from '../ai/models.config.js';
import { FailedModels } from './failed-models.js';
import { pickStandIns } from './stand-ins.js';

const model = (id: string) => MODELS.find((m) => m.id === id)!;
const ids = (chosen: string, failed: string[] = [], usable = MODELS) =>
  pickStandIns(model(chosen), usable, (id) => failed.includes(id)).map(
    (m) => m.id,
  );

describe('pickStandIns', () => {
  it('only names models that exist', () => {
    expect(FALLBACK_ORDER.filter((id) => !model(id))).toEqual([]);
  });

  it('takes two of other providers, best first', () => {
    expect(ids('gemini-flash-lite')).toEqual([
      'vaaya-deepseek-v4-1-flash',
      'gemma-4-26b',
    ]);
    expect(ids('vaaya-deepseek-v4-1-flash')).toEqual([
      'gemini-flash-lite',
      'gemma-4-26b',
    ]);
  });

  it('puts those that just failed last', () => {
    expect(ids('gemini-flash-lite', ['vaaya-deepseek-v4-1-flash'])).toEqual([
      'gemma-4-26b',
      'vaaya-gemma-4-26b',
    ]);
  });

  it('uses the same provider, or one that failed, when there is nothing else', () => {
    const gemini = MODELS.filter((m) => m.provider === 'gemini');
    expect(ids('gemini-flash-lite', [], gemini)).toEqual([
      'gemini-3-1-flash-lite',
    ]);
    expect(ids('gemini-flash-lite', ['gemini-3-1-flash-lite'], gemini)).toEqual(
      ['gemini-3-1-flash-lite'],
    );
    expect(ids('gemini-flash-lite', [], [])).toEqual([]);
  });
});

describe('FailedModels', () => {
  it('forgets after a minute', () => {
    const failed = new FailedModels();
    failed.note('a', 1_000);
    expect(failed.recently('a', 60_999)).toBe(true);
    expect(failed.recently('a', 61_000)).toBe(false);
    expect(failed.recently('b', 1_000)).toBe(false);
  });
});
