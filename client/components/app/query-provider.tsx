'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * One QueryClient per browser tab, created inside the component (never at module level:
 * on the server a module-level client would be shared by every user's render). It is
 * dropped when the provider unmounts, so the next account never sees the previous one's
 * history.
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  // The clear is deferred one tick: React StrictMode's dev remount runs cleanup and setup
  // back to back, and the setup cancels the pending clear, so a live tab keeps its cache.
  // A real unmount (logout navigates away) lets the timer fire. Never cleared while
  // observers are live: that would let them refetch with a dead session.
  const pendingClear = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(pendingClear.current);
    return () => {
      pendingClear.current = setTimeout(() => client.clear(), 0);
    };
  }, [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
