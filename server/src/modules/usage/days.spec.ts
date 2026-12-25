import { describe, expect, it } from 'vitest';
import {
  nextPacificMidnight,
  nextUtcMidnight,
  pacificDay,
  utcDay,
} from './days.js';

const at = (iso: string) => new Date(iso);

describe('utcDay', () => {
  it('changes at 00:00 UTC', () => {
    expect(utcDay(at('2026-12-24T23:59:59.999Z'))).toBe('2026-12-24');
    expect(utcDay(at('2026-12-25T00:00:00.000Z'))).toBe('2026-12-25');
  });
});

describe('nextUtcMidnight', () => {
  it.each([
    ['2026-12-24T13:00:00Z', '2026-12-25T00:00:00.000Z'],
    ['2026-12-31T23:59:59.999Z', '2027-01-01T00:00:00.000Z'],
    // Exactly midnight already belongs to the new day.
    ['2026-12-24T00:00:00Z', '2026-12-25T00:00:00.000Z'],
  ])('%s -> %s', (now, next) => {
    expect(nextUtcMidnight(at(now)).toISOString()).toBe(next);
  });
});

describe('pacificDay', () => {
  it.each([
    ['2026-12-24T07:59:00Z', '2026-12-23'],
    ['2026-12-24T08:00:00Z', '2026-12-24'],
    ['2026-07-10T06:59:00Z', '2026-07-09'],
    ['2026-07-10T07:00:00Z', '2026-07-10'],
  ])('%s -> %s', (now, day) => {
    expect(pacificDay(at(now))).toBe(day);
  });
});

describe('nextPacificMidnight', () => {
  it.each([
    ['2026-12-24T07:59:00Z', '2026-12-24T08:00:00.000Z'],
    ['2026-12-31T20:00:00Z', '2027-01-01T08:00:00.000Z'],
    ['2026-07-10T07:00:00Z', '2026-07-11T07:00:00.000Z'],
    // 8 March: the clock goes forward, the day has 23 hours.
    ['2026-03-08T07:59:00Z', '2026-03-08T08:00:00.000Z'],
    ['2026-03-08T08:00:00Z', '2026-03-09T07:00:00.000Z'],
    ['2026-03-08T20:00:00Z', '2026-03-09T07:00:00.000Z'],
    // 1 November: the clock goes back, the day has 25 hours.
    ['2026-11-01T06:59:00Z', '2026-11-01T07:00:00.000Z'],
    ['2026-11-01T07:00:00Z', '2026-11-02T08:00:00.000Z'],
    ['2026-11-01T20:00:00Z', '2026-11-02T08:00:00.000Z'],
  ])('%s -> %s', (now, next) => {
    expect(nextPacificMidnight(at(now)).toISOString()).toBe(next);
  });
});
