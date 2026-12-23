'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { cleanSearchQuery, type SearchHit, type SearchPage } from '@ai-chatbot/shared';
import { apiFetch } from './api';

/** Results for `q`, loaded page by page; sends nothing while `q` is not searchable. */
export function useSearch(q: string) {
  const clean = cleanSearchQuery(q);
  return useInfiniteQuery({
    queryKey: ['search', clean],
    enabled: clean !== null,
    queryFn: ({ pageParam, signal }) => {
      const qs = new URLSearchParams({ q: clean ?? '' });
      if (pageParam) qs.set('cursor', pageParam);
      return apiFetch<SearchPage>(`/search?${qs.toString()}`, { signal });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    // Never reused: a rename or a delete since the last search would show stale results.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** `value` once it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** A project opens its page, a title the conversation at its end, a message at that message. */
export function hitHref(hit: SearchHit): string {
  if (hit.kind === 'project') return `/projects/${hit.id}`;
  return hit.kind === 'message'
    ? `/c/${hit.id}?m=${encodeURIComponent(hit.messageId)}`
    : `/c/${hit.id}`;
}

/** "Hôm nay", "Hôm qua", else the date; days are the browser's local days. */
export function dayLabel(
  iso: string,
  now: Date,
  locale: string,
  words: { today: string; yesterday: string },
): string {
  const at = new Date(iso);
  const midnight = (daysAgo: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  if (at >= midnight(0)) return words.today;
  if (at >= midnight(1)) return words.yesterday;
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(at);
}
