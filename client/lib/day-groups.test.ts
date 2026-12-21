import { describe, expect, it } from 'vitest';
import type { ConversationSummary } from '@ai-chatbot/shared';
import { groupByDay } from './day-groups';

// Asia/Ho_Chi_Minh is UTC+7, no DST. vitest.setup.ts pins TZ; fail loudly if it did not stick.
const c = (id: string, lastMessageAt: string): ConversationSummary => ({
  id,
  title: id,
  lastMessageAt,
});

describe('groupByDay', () => {
  it('runs in the pinned time zone', () => {
    expect(new Date().getTimezoneOffset()).toBe(-420);
  });

  // 23:30 local on the 21st = 16:30Z on the 21st
  const lateEvening = c('a', '2026-12-21T16:30:00.000Z');

  it('puts yesterday evening in last7 once local midnight has passed', () => {
    // 00:01 local on the 22nd = 17:01Z on the 21st
    expect(groupByDay([lateEvening], new Date('2026-12-21T17:01:00.000Z'))).toEqual([
      { group: 'last7', items: [lateEvening] },
    ]);
  });

  it('keeps it in today one minute before local midnight', () => {
    // 23:59 local on the 21st = 16:59Z
    expect(groupByDay([lateEvening], new Date('2026-12-21T16:59:00.000Z'))).toEqual([
      { group: 'today', items: [lateEvening] },
    ]);
  });

  it('puts an item 8 days old in older and omits empty groups, keeping order', () => {
    const now = new Date('2026-12-21T05:00:00.000Z');
    const fresh = c('f', '2026-12-21T04:00:00.000Z');
    const week = c('w', '2026-12-15T04:00:00.000Z');
    const old = c('o', '2026-12-13T04:00:00.000Z');
    const old2 = c('o2', '2026-11-01T04:00:00.000Z');
    expect(groupByDay([fresh, week, old, old2], now)).toEqual([
      { group: 'today', items: [fresh] },
      { group: 'last7', items: [week] },
      { group: 'older', items: [old, old2] },
    ]);
    expect(groupByDay([old], now)).toEqual([{ group: 'older', items: [old] }]);
    expect(groupByDay([], now)).toEqual([]);
  });
});
