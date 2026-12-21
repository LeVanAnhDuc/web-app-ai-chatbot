'use client';

import { useCallback, useSyncExternalStore } from 'react';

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

export function useConversationTitle(
  id: string,
  initial: string | null,
): [string | null, (title: string) => void] {
  const title = useSyncExternalStore(
    subscribe,
    () => titles.get(id) ?? initial,
    () => initial,
  );
  const setTitle = useCallback(
    (next: string) => {
      titles.set(id, next);
      listeners.forEach((listener) => listener());
    },
    [id],
  );
  return [title, setTitle];
}
