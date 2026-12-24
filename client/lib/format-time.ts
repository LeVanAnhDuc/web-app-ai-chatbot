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
