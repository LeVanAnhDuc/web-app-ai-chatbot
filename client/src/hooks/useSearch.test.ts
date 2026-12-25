import { describe, expect, it } from 'vitest';
import { dayLabel, hitHref } from './useSearch';

const words = { today: 'Hôm nay', yesterday: 'Hôm qua' };

describe('dayLabel', () => {
  // 23 Dec 2026, 09:00 in Vietnam (the test time zone).
  const now = new Date('2026-12-23T02:00:00.000Z');
  it.each([
    ['2026-12-22T17:00:00.000Z', 'Hôm nay'], // local midnight
    ['2026-12-22T16:59:59.000Z', 'Hôm qua'],
    ['2026-12-21T17:00:00.000Z', 'Hôm qua'],
    ['2026-12-21T16:59:59.000Z', '21 thg 12'],
    ['2026-12-03T05:00:00.000Z', '3 thg 12'],
    ['2025-11-28T05:00:00.000Z', '28 thg 11, 2025'],
  ])('%s is %s', (iso, label) => {
    expect(dayLabel(iso, now, 'vi', words)).toBe(label);
  });
});

describe('hitHref', () => {
  const base = { id: 'c1', title: 't', lastMessageAt: '', project: null, matches: [] };
  it('opens a project, a title at the end and a message at the message', () => {
    expect(hitHref({ kind: 'title', ...base })).toBe('/c/c1');
    expect(
      hitHref({ kind: 'project', id: 'p1', name: 'p', matches: [], conversationCount: 0 }),
    ).toBe('/projects/p1');
    expect(
      hitHref({ kind: 'message', ...base, messageId: 'a b&c', role: 'user', snippet: '' }),
    ).toBe('/c/c1?m=a%20b%26c');
  });
});
