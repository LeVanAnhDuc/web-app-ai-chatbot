'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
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
  // A computer that slept through the reset fires its timer late: look again on coming back.
  useEffect(() => {
    function catchUp() {
      // Checked here: nothing re-renders between the logout and the unmount.
      if (isSigningOut(qc)) return;
      const resetsAt = qc.getQueryData<UsageToday>(usageTodayKey)?.resetsAt;
      if (!resetsAt || Date.now() < Date.parse(resetsAt)) return;
      void qc.refetchQueries({ queryKey: usageTodayKey }, { cancelRefetch: false });
    }
    const events = ['focus', 'online'];
    events.forEach((e) => window.addEventListener(e, catchUp));
    return () => events.forEach((e) => window.removeEventListener(e, catchUp));
  }, [qc]);
  return useQuery({
    queryKey: usageTodayKey,
    queryFn: async () => {
      const cached = qc.getQueryData<UsageToday>(usageTodayKey);
      // An interval armed before the logout still fires: answer it without a request.
      if (cached && isSigningOut(qc)) return cached;
      const today = await apiFetch<UsageToday>('/usage/today');
      // A new day: the history has gained one too.
      if (cached && cached.resetsAt !== today.resetsAt) {
        void qc.invalidateQueries({ queryKey: usageHistoryKey });
      }
      return today;
    },
    enabled: !isSigningOut(qc),
    // Every answered message changes these numbers.
    refetchOnMount: 'always',
    refetchInterval: (query) => {
      const resetsAt = query.state.data?.resetsAt;
      if (!resetsAt || isSigningOut(qc)) return false;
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
    // Asked at the time of the event: `enabled` is the last render's.
    refetchOnWindowFocus: () => !isSigningOut(qc),
    refetchOnReconnect: () => !isSigningOut(qc),
  });
}

/** Tokens still allowed today, or null when the model has no limit. */
export function leftOf({ used, limit }: ModelUsage): number | null {
  return limit === null ? null : Math.max(0, limit - used);
}
