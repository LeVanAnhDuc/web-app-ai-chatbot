/** The UTC day of `now`, as YYYY-MM-DD. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function nextUtcMidnight(now: Date): Date {
  return new Date(`${dayAfter(utcDay(now))}T00:00:00Z`);
}

const PACIFIC = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The day of `now` in California, as YYYY-MM-DD. */
export function pacificDay(now: Date): string {
  const parts = PACIFIC.formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function nextPacificMidnight(now: Date): Date {
  const next = dayAfter(pacificDay(now));
  // Midnight there is 07:00 UTC in summer; in winter that is still 23:00.
  const summer = new Date(`${next}T07:00:00Z`);
  return pacificDay(summer) === next ? summer : new Date(`${next}T08:00:00Z`);
}

function dayAfter(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return utcDay(date);
}
