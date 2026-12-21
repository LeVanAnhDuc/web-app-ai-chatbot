'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';

/**
 * One QueryClient per browser tab, created inside the component (never at module level:
 * on the server a module-level client would be shared by every user's render). Logout
 * clears it, so the next account never sees the previous one's history.
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  // Dropped on unmount (logout navigates away, a new login mounts a fresh provider), never
  // while observers are live: clearing then would let them refetch with a dead session.
  useEffect(() => () => client.clear(), [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
