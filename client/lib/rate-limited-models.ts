// A model that just answered PROVIDER_RATE_LIMITED is flagged for a minute (FR-05).
// In memory only, on purpose: the flag is a hint, never a block, and a reload may forget it.

export const RATE_LIMIT_WINDOW_MS = 60_000;

const markedAt = new Map<string, number>();

export function markRateLimited(modelId: string, now: number = Date.now()): void {
  markedAt.set(modelId, now);
}

export function isRateLimited(modelId: string, now: number = Date.now()): boolean {
  const at = markedAt.get(modelId);
  return at !== undefined && now - at < RATE_LIMIT_WINDOW_MS;
}

/** Test helper. */
export function clearRateLimited(): void {
  markedAt.clear();
}
