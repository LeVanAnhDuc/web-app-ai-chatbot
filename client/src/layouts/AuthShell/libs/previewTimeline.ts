export type PreviewProvider = 'gemini' | 'groq' | 'openrouter';

export type PreviewMessage = {
  role: 'user' | 'assistant';
  text: string;
  provider?: PreviewProvider;
  model?: string;
};

export type PreviewStage = 'user' | 'thinking' | 'typing' | 'done' | 'hold' | 'fade';

export type PreviewState = {
  /** How many messages of the script have appeared. */
  shown: number;
  stage: PreviewStage;
  /** Words of the newest assistant reply revealed so far. */
  words: number;
};

export const TIMING = {
  afterUser: 700,
  thinking: 1100,
  perWord: 80,
  afterReply: 600,
  hold: 2600,
  fade: 450,
} as const;

export const initialState: PreviewState = { shown: 1, stage: 'user', words: 0 };

export function wordsOf(text: string): string[] {
  return text.split(' ');
}

/** The state with every message fully revealed (used for reduced motion). */
export function finalState(script: PreviewMessage[]): PreviewState {
  const last = script[script.length - 1];
  return { shown: script.length, stage: 'done', words: last ? wordsOf(last.text).length : 0 };
}

function showNext(script: PreviewMessage[], state: PreviewState): PreviewState {
  const shown = state.shown + 1;
  const isUser = script[shown - 1]?.role === 'user';
  return { shown, stage: isUser ? 'user' : 'thinking', words: 0 };
}

/**
 * Pure step function: from `state`, wait `wait` ms and the preview becomes `next`.
 * The loop is initialState -> ... -> fade -> initialState.
 */
export function advance(
  script: PreviewMessage[],
  state: PreviewState,
): { next: PreviewState; wait: number } {
  switch (state.stage) {
    case 'user':
      return { next: showNext(script, state), wait: TIMING.afterUser };
    case 'thinking':
      return { next: { ...state, stage: 'typing', words: 1 }, wait: TIMING.thinking };
    case 'typing': {
      const total = wordsOf(script[state.shown - 1]?.text ?? '').length;
      if (state.words < total) {
        return { next: { ...state, words: state.words + 1 }, wait: TIMING.perWord };
      }
      return { next: { ...state, stage: 'done' }, wait: TIMING.perWord };
    }
    case 'done':
      if (state.shown >= script.length) {
        return { next: { ...state, stage: 'hold' }, wait: TIMING.afterReply };
      }
      return { next: showNext(script, state), wait: TIMING.afterReply };
    case 'hold':
      return { next: { ...state, stage: 'fade' }, wait: TIMING.hold };
    case 'fade':
      return { next: initialState, wait: TIMING.fade };
  }
}

/** Milliseconds from initialState back to initialState. */
export function totalDuration(script: PreviewMessage[]): number {
  let sum = 0;
  let state = initialState;
  do {
    const step = advance(script, state);
    sum += step.wait;
    state = step.next;
  } while (!(state.stage === 'user' && state.shown === 1));
  return sum;
}
