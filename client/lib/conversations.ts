'use client';

import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import { LIST_DEFAULT, type ConversationPage, type ConversationSummary } from '@ai-chatbot/shared';
import { apiFetch } from './api';

export const conversationsKey = ['conversations'] as const;

type ListData = InfiniteData<ConversationPage, string | null>;

// Clients whose session ended (the logout POST succeeded). Keyed by client, not a global
// flag: the next login mounts a fresh QueryClient and so starts with the flag off.
const signingOut = new WeakSet<QueryClient>();

/** After the logout POST succeeded: no more list refetches, they would carry a dead session. */
export function markSigningOut(qc: QueryClient): void {
  signingOut.add(qc);
}

/** True once this client's session ended; list refetches must stop. */
export function isSigningOut(qc: QueryClient): boolean {
  return signingOut.has(qc);
}

export function useConversations() {
  const qc = useQueryClient();
  return useInfiniteQuery({
    // Coming back to the tab picks up changes made on another device (design.md).
    refetchOnWindowFocus: () => !signingOut.has(qc),
    queryKey: conversationsKey,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(LIST_DEFAULT) });
      if (pageParam) qs.set('cursor', pageParam);
      return apiFetch<ConversationPage>(`/conversations?${qs.toString()}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

function mapPages(
  qc: QueryClient,
  fn: (items: ConversationSummary[], index: number) => ConversationSummary[],
): void {
  // A list that was never loaded stays untouched: its first fetch will see the change.
  qc.setQueryData<ListData>(conversationsKey, (old) =>
    old ? { ...old, pages: old.pages.map((p, i) => ({ ...p, items: fn(p.items, i) })) } : old,
  );
}

/**
 * A send was accepted: put the conversation first. A row the cache already holds keeps its
 * title (a rename must survive the next send); only a row it does not hold takes `e.title`.
 */
export function bumpConversation(
  qc: QueryClient,
  e: { id: string; title: string },
  now: Date = new Date(),
): void {
  const known = qc
    .getQueryData<ListData>(conversationsKey)
    ?.pages.flatMap((p) => p.items)
    .find((item) => item.id === e.id);
  const row: ConversationSummary = {
    id: e.id,
    title: known?.title ?? e.title,
    lastMessageAt: now.toISOString(),
  };
  mapPages(qc, (items, i) => {
    const rest = items.filter((item) => item.id !== e.id);
    return i === 0 ? [row, ...rest] : rest;
  });
}

export function removeConversation(qc: QueryClient, id: string): void {
  mapPages(qc, (items) => items.filter((item) => item.id !== id));
}

export function renameInCache(qc: QueryClient, id: string, title: string): void {
  mapPages(qc, (items) => items.map((item) => (item.id === id ? { ...item, title } : item)));
}

/** The two ChatView seams: bump on an accepted send, reconcile with the server once a stream ends. */
export function useConversationSync() {
  const qc = useQueryClient();
  return useMemo(
    () => ({
      onConversationActivity: (e: { id: string; title: string }) => {
        if (!signingOut.has(qc)) bumpConversation(qc, e);
      },
      onStreamEnd: () => {
        if (!signingOut.has(qc)) void qc.invalidateQueries({ queryKey: conversationsKey });
      },
    }),
    [qc],
  );
}
