import { describe, expect, it } from 'vitest';
import { advance, initialState, totalDuration, type PreviewMessage } from './preview-timeline';

const script: PreviewMessage[] = [
  { role: 'user', text: 'hi' },
  { role: 'assistant', provider: 'gemini', model: 'G', text: 'one two' },
  { role: 'assistant', provider: 'groq', model: 'Q', text: 'three' },
];

describe('preview timeline', () => {
  it('starts with only the first user bubble', () => {
    expect(initialState).toEqual({ shown: 1, stage: 'user', words: 0 });
  });

  it('walks user -> thinking -> typing word by word -> done -> next -> hold -> fade -> restart', () => {
    const seen: string[] = [];
    let state = initialState;
    for (let i = 0; i < 40; i += 1) {
      const step = advance(script, state);
      state = step.next;
      seen.push(`${state.shown}:${state.stage}:${state.words}`);
      if (state.stage === 'user' && state.shown === 1) break;
    }
    expect(seen).toEqual([
      '2:thinking:0',
      '2:typing:1',
      '2:typing:2',
      '2:done:2',
      '3:thinking:0',
      '3:typing:1',
      '3:done:1',
      '3:hold:1',
      '3:fade:1',
      '1:user:0',
    ]);
  });

  it('thinks for ~1.1s and holds ~2.6s', () => {
    expect(advance(script, { shown: 2, stage: 'thinking', words: 0 }).wait).toBe(1100);
    expect(advance(script, { shown: 3, stage: 'hold', words: 1 }).wait).toBe(2600);
  });

  it('totalDuration sums every wait of one loop', () => {
    let sum = 0;
    let state = initialState;
    do {
      const step = advance(script, state);
      sum += step.wait;
      state = step.next;
    } while (!(state.stage === 'user' && state.shown === 1));
    expect(totalDuration(script)).toBe(sum);
  });
});
