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

/** The sidebar list. As a prefix it also matches the list of every project. */
export const conversationsKey = ['conversations'] as const;

const listKey = (projectId: string | null) =>
  projectId === null ? conversationsKey : ([...conversationsKey, projectId] as const);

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

/** The conversations outside every project, or those of one. */
export function useConversations(projectId: string | null = null) {
  const qc = useQueryClient();
  return useInfiniteQuery({
    // Coming back to the tab picks up changes made on another device (design.md).
    refetchOnWindowFocus: () => !signingOut.has(qc),
    queryKey: listKey(projectId),
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(LIST_DEFAULT) });
      if (projectId !== null) qs.set('projectId', projectId);
      if (pageParam) qs.set('cursor', pageParam);
      return apiFetch<ConversationPage>(`/conversations?${qs.toString()}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

function mapPages(
  old: ListData | undefined,
  fn: (items: ConversationSummary[], index: number) => ConversationSummary[],
): ListData | undefined {
  // A list that was never loaded stays untouched: its first fetch will see the change.
  return old && { ...old, pages: old.pages.map((p, i) => ({ ...p, items: fn(p.items, i) })) };
}

/**
 * A send was accepted: put the conversation first. A row the cache already holds keeps its
 * title (a rename must survive the next send); only a row it does not hold takes `e.title`.
 */
export function bumpConversation(
  qc: QueryClient,
  e: { id: string; title: string },
  now: Date = new Date(),
  projectId: string | null = null,
): void {
  const key = listKey(projectId);
  const known = qc
    .getQueryData<ListData>(key)
    ?.pages.flatMap((p) => p.items)
    .find((item) => item.id === e.id);
  const row: ConversationSummary = {
    id: e.id,
    title: known?.title ?? e.title,
    lastMessageAt: now.toISOString(),
  };
  qc.setQueryData<ListData>(key, (old) =>
    mapPages(old, (items, i) => {
      const rest = items.filter((item) => item.id !== e.id);
      return i === 0 ? [row, ...rest] : rest;
    }),
  );
}

export function removeConversation(qc: QueryClient, id: string): void {
  qc.setQueriesData<ListData>({ queryKey: conversationsKey }, (old) =>
    mapPages(old, (items) => items.filter((item) => item.id !== id)),
  );
}

export function renameInCache(qc: QueryClient, id: string, title: string): void {
  qc.setQueriesData<ListData>({ queryKey: conversationsKey }, (old) =>
    mapPages(old, (items) => items.map((item) => (item.id === id ? { ...item, title } : item))),
  );
}

/**
 * The two ChatView seams: bump on an accepted send, reconcile with the server once a stream
 * ends. `projectId`: where the conversation is listed.
 */
export function useConversationSync(projectId: string | null = null) {
  const qc = useQueryClient();
  return useMemo(
    () => ({
      onConversationActivity: (e: { id: string; title: string }) => {
        if (!signingOut.has(qc)) bumpConversation(qc, e, new Date(), projectId);
      },
      onStreamEnd: () => {
        if (signingOut.has(qc)) return;
        void qc.invalidateQueries({ queryKey: conversationsKey });
        // Its project moved to the front of the list of projects.
        if (projectId !== null) void qc.invalidateQueries({ queryKey: ['projects'], exact: true });
      },
    }),
    [qc, projectId],
  );
}
