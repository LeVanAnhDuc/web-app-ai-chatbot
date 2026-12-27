/** An instant as "HH:mm" in the browser's time zone. */
export function formatTime(iso: string): string {
  const at = new Date(iso);
  return [at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
}

/** When daily limits start over, the next 00:00 UTC, as "HH:mm" in the browser's time zone. */
export function quotaResetTime(): string {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return formatTime(new Date(next).toISOString());
}

/** The day of an instant as "02/12/2026" in the browser's time zone. */
export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso));
}

/** "2026-12-24" -> "24/12". From the text: a Date would shift the UTC day in some time zones. */
export function shortDay(day: string): string {
  const [, month, date] = day.split('-');
  return `${date}/${month}`;
}
