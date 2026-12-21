'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';

// Titles set at runtime (first message of a new chat now, rename in part 3), shared by
// everything that shows the same conversation: top bar, sidebar, page. Ids without an
// entry fall back to the title the page was rendered with.
const titles = new Map<string, string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// The server title each id was last rendered with. When it changes, the server has a newer
// title than anything stored here (another device renamed it, a refetch landed): it wins.
const seenInitial = new Map<string, string | null>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function useConversationTitle(
  id: string,
  initial: string | null,
): [string | null, (title: string) => void] {
  useEffect(() => {
    if (seenInitial.has(id) && seenInitial.get(id) !== initial && initial !== null) {
      titles.set(id, initial);
      notify();
    }
    seenInitial.set(id, initial);
  }, [id, initial]);
  const title = useSyncExternalStore(
    subscribe,
    () => titles.get(id) ?? initial,
    () => initial,
  );
  const setTitle = useCallback(
    (next: string) => {
      titles.set(id, next);
      notify();
    },
    [id],
  );
  return [title, setTitle];
}
