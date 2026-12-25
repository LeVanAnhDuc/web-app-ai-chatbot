import { describe, expect, it } from 'vitest';
import {
  SEARCH_QUERY_MAX,
  TITLE_MAX,
  answerVersion,
  cleanSearchQuery,
  canContinue,
  hasWrites,
  isPickable,
  keptParts,
  makeTitle,
  partsText,
} from './chat';

describe('makeTitle', () => {
  it('trims and collapses whitespace', () => {
    expect(makeTitle('  Giải   thích\nuseEffect ')).toBe('Giải thích useEffect');
  });

  it('keeps a title of exactly TITLE_MAX characters whole', () => {
    expect(makeTitle('a'.repeat(TITLE_MAX))).toBe('a'.repeat(TITLE_MAX));
  });

  it('cuts a 61-char input to 60 chars plus an ellipsis', () => {
    expect(makeTitle('a'.repeat(61))).toBe(`${'a'.repeat(60)}…`);
  });

  it('stays within 100 code points for ZWJ emoji, cutting whole graphemes', () => {
    const family = '👨‍👩‍👧‍👦';
    const title = makeTitle(family.repeat(60));
    expect(title.endsWith('…')).toBe(true);
    expect([...title].length).toBeLessThanOrEqual(100);
    const body = title.slice(0, -1);
    expect(body.length).toBeGreaterThan(0);
    expect(body).toBe(family.repeat(body.length / family.length));
  });

  it('never cuts inside a combined grapheme', () => {
    // 'ệ' decomposed = e + U+0323 + U+0302 (3 code units, 1 grapheme)
    const decomposed = 'e\u0323\u0302';
    const input = 'a'.repeat(59) + decomposed + 'bcd';
    const title = makeTitle(input);
    expect(title).toBe(`${'a'.repeat(59)}${decomposed}…`);
    expect([...new Intl.Segmenter().segment(title.slice(0, -1))].length).toBe(60);
  });
});

describe('cleanSearchQuery', () => {
  it('trims and collapses whitespace', () => {
    expect(cleanSearchQuery('  cau   hinh ')).toBe('cau hinh');
  });

  it('is null when too short, too long or only spaces', () => {
    for (const q of ['', '     ', ' a ', 'á'.normalize('NFD'), 'a'.repeat(SEARCH_QUERY_MAX + 1)]) {
      expect(cleanSearchQuery(q)).toBeNull();
    }
    expect(cleanSearchQuery('ab')).toBe('ab');
    expect(cleanSearchQuery('a'.repeat(SEARCH_QUERY_MAX))).toHaveLength(SEARCH_QUERY_MAX);
  });
});

describe('isPickable', () => {
  it('needs text and an answer that did not fail', () => {
    expect(isPickable({ status: 'complete', text: 'a' })).toBe(true);
    expect(isPickable({ status: 'stopped', text: 'a' })).toBe(true);
    expect(isPickable({ status: 'error', text: 'a' })).toBe(false);
    expect(isPickable({ status: 'complete', text: '' })).toBe(false);
    expect(isPickable({ status: 'stopped', text: '' })).toBe(false);
  });
});

describe('partsText', () => {
  const text = (t: string) => ({ type: 'text', text: t });

  it('joins neighbouring texts as they are', () => {
    expect(partsText([text('a'), text('b')])).toBe('ab');
  });

  it('puts a blank line between texts that a tool or a step separates', () => {
    expect(
      partsText([
        { type: 'step-start' },
        text('a'),
        { type: 'dynamic-tool' },
        { type: 'step-start' },
        text('b'),
      ]),
    ).toBe('a\n\nb');
  });

  it('puts none before the first or after the last text, nor around an empty one', () => {
    const tool = { type: 'dynamic-tool' };
    expect(partsText([tool, text('a'), tool, text(''), tool])).toBe('a');
    expect(partsText([tool])).toBe('');
    expect(partsText([])).toBe('');
  });

  it('reads no other part, even one that has a text', () => {
    expect(partsText([{ type: 'reasoning', text: 'x' }, text('a')])).toBe('a');
  });
});

const toolText = { type: 'text', text: 'a' };
const call = (access: string, state: string, outcome?: string) => ({
  type: 'dynamic-tool',
  state,
  toolMetadata: { access, ...(outcome ? { outcome } : {}) },
});
const done = call('read', 'output-available');
const waiting = call('write', 'input-available', 'waiting');

describe('canContinue', () => {
  it('needs an answer that failed or was stopped', () => {
    expect(canContinue({ status: 'error', parts: [done] })).toBe(true);
    expect(canContinue({ status: 'stopped', parts: [done] })).toBe(true);
    expect(canContinue({ status: 'complete', parts: [done] })).toBe(false);
    expect(canContinue({ status: 'waiting', parts: [done] })).toBe(false);
  });

  it('needs a tool call that is settled', () => {
    expect(canContinue({ status: 'error', parts: [toolText] })).toBe(false);
    expect(canContinue({ status: 'error', parts: [waiting] })).toBe(false);
    expect(canContinue({ status: 'stopped', parts: [call('write', 'output-error', 'unknown')] })).toBe(
      true,
    );
  });
});

describe('keptParts', () => {
  const start = { type: 'step-start' };

  it('cuts the text after the last tool call and keeps what is before it', () => {
    expect(keptParts([start, toolText, done, start, toolText, done, start, toolText])).toEqual([
      start,
      toolText,
      done,
      start,
      toolText,
      done,
    ]);
  });

  it('keeps nothing of an answer without a tool call', () => {
    expect(keptParts([start, toolText])).toEqual([]);
  });
});

describe('answerVersion', () => {
  const start = { type: 'step-start' };
  const withId = (toolCallId: string, part = done) => ({ ...part, toolCallId });

  it('counts the tool calls and says whether one waits', () => {
    expect(answerVersion([start, toolText])).toBe('0');
    expect(answerVersion([start, withId('a'), withId('b')])).toBe('2');
    expect(answerVersion([start, withId('a'), withId('b', waiting)])).toBe('2?');
  });

  it('counts an id again in a later step, but once in the same step', () => {
    expect(answerVersion([start, withId('a'), start, withId('a')])).toBe('2');
    expect(answerVersion([start, withId('a'), withId('a')])).toBe('1');
  });

  it('is the same before and after a running call ends, and for the kept parts', () => {
    const running = call('write', 'input-available');
    const parts = [start, withId('a', running), start, toolText];
    expect(answerVersion(parts)).toBe('1');
    expect(answerVersion([start, withId('a'), start, toolText])).toBe('1');
    expect(answerVersion(keptParts(parts))).toBe('1');
  });
});

describe('hasWrites', () => {
  it('counts a write or delete that has a result, or that nobody knows about', () => {
    expect(hasWrites([call('write', 'output-available')])).toBe(true);
    expect(hasWrites([call('delete', 'output-available')])).toBe(true);
    expect(hasWrites([toolText, call('write', 'output-error', 'unknown')])).toBe(true);
  });

  it('counts no call that did not run, that the app refused, or that only reads', () => {
    expect(
      hasWrites([
        call('write', 'output-error', 'denied'),
        call('write', 'output-error', 'blocked'),
        call('write', 'output-error', 'needs_auth'),
        call('write', 'output-error'),
        waiting,
        done,
        call('read', 'output-error', 'unknown'),
        { type: 'dynamic-tool', state: 'output-available' },
        toolText,
      ]),
    ).toBe(false);
  });
});
