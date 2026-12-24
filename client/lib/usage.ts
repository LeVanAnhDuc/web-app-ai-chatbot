'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ModelUsage, UsageHistory, UsageToday } from '@ai-chatbot/shared';
import { apiFetch } from './api';
import { isSigningOut } from './conversations';

export const usageTodayKey = ['usage', 'today'] as const;
const usageHistoryKey = ['usage', 'history'] as const;

/** Past the reset time and still the old day (clock skew, a failed fetch): ask again this often. */
const RESET_RETRY_MS = 60_000;
/** A day is the longest wait there is; a much longer one overflows the timer and spins. */
const RESET_WAIT_MAX_MS = 86_400_000;

/** Today's usage of each model. Fetched again when the day resets, so a page left open catches up. */
export function useUsageToday() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: usageTodayKey,
    queryFn: () => apiFetch<UsageToday>('/usage/today'),
    enabled: !isSigningOut(qc),
    // Every answered message changes these numbers.
    refetchOnMount: 'always',
    refetchInterval: (query) => {
      const resetsAt = query.state.data?.resetsAt;
      if (!resetsAt) return false;
      // A second late, so the server is on the new day too.
      const wait = Date.parse(resetsAt) + 1000 - Date.now();
      return wait > 0 ? Math.min(wait, RESET_WAIT_MAX_MS) : RESET_RETRY_MS;
    },
    refetchIntervalInBackground: true,
  });
}

export function useUsageHistory() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: usageHistoryKey,
    queryFn: () => apiFetch<UsageHistory>('/usage/history'),
    enabled: !isSigningOut(qc),
    refetchOnMount: 'always',
  });
}

/** Tokens still allowed today, or null when the model has no limit. */
export function leftOf({ used, limit }: ModelUsage): number | null {
  return limit === null ? null : Math.max(0, limit - used);
}
