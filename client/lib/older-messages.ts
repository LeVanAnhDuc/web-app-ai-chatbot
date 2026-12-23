'use client';

import { useCallback, useRef, useState } from 'react';
import { apiFetch } from './api';
import type { ChatMessage } from './chat-transport';

/** A run of messages, oldest first; `olderCursor` is null when none are older. */
export interface MessagePage {
  messages: ChatMessage[];
  olderCursor: string | null;
}

interface State {
  older: ChatMessage[];
  cursor: string | null;
  status: 'idle' | 'loading' | 'error';
}

/**
 * Messages older than the ones `useChat` holds. They stay out of `useChat` on purpose: it
 * writes the end of its own list while an answer streams (ADR-0011). Screen order is
 * `[...older, ...live]`.
 */
export function useOlderMessages(id: string, initialCursor: string | null) {
  const [state, setState] = useState<State>({ older: [], cursor: initialCursor, status: 'idle' });
  // What the callbacks read: two calls in one tick must not both see "idle".
  const latest = useRef(state);
  // Bumped when the list is replaced, so a page requested for the old one is dropped.
  const generation = useRef(0);

  const commit = useCallback((change: Partial<State>) => {
    latest.current = { ...latest.current, ...change };
    setState(latest.current);
  }, []);

  const load = useCallback(() => {
    const { cursor } = latest.current;
    if (cursor === null) return;
    const mine = generation.current;
    commit({ status: 'loading' });
    apiFetch<MessagePage>(
      `/conversations/${encodeURIComponent(id)}/messages?${new URLSearchParams({ cursor })}`,
    )
      .then((page) => {
        if (mine !== generation.current) return;
        commit({
          older: [...page.messages, ...latest.current.older],
          cursor: page.olderCursor,
          status: 'idle',
        });
      })
      .catch(() => {
        if (mine === generation.current) commit({ status: 'error' });
      });
  }, [id, commit]);

  const loadMore = useCallback(() => {
    if (latest.current.status === 'idle') load();
  }, [load]);

  /** After an error only: a failed page is never asked for again by itself. */
  const retry = useCallback(() => {
    if (latest.current.status === 'error') load();
  }, [load]);

  const replace = useCallback(
    (older: ChatMessage[], cursor: string | null) => {
      generation.current += 1;
      commit({ older, cursor, status: 'idle' });
    },
    [commit],
  );

  /** Drops `messageId` and what follows it here; returns how to undo that. */
  const truncateFrom = useCallback(
    (messageId: string): (() => void) => {
      const { older } = latest.current;
      const at = older.findIndex((m) => m.id === messageId);
      if (at === -1) return () => undefined;
      const mine = generation.current;
      const removed = older.slice(at);
      commit({ older: older.slice(0, at) });
      return () => {
        // Pages loaded meanwhile went in front, so the removed end still fits.
        if (mine === generation.current) commit({ older: [...latest.current.older, ...removed] });
      };
    },
    [commit],
  );

  const reset = useCallback((cursor: string | null) => replace([], cursor), [replace]);
  /** The messages before the live ones, as read around a message further back. */
  const showAround = useCallback(
    (page: MessagePage) => replace(page.messages, page.olderCursor),
    [replace],
  );

  return {
    older: state.older,
    hasMore: state.cursor !== null,
    status: state.status,
    loadMore,
    retry,
    truncateFrom,
    reset,
    showAround,
  };
}
