import type { ReactNode } from 'react';
import { AppShell } from '@/components/app/app-shell';
import { SessionGate } from '@/components/app/session-gate';
import { getCurrentUser } from '@/requests/server';

// Reads cookies, so every route under (app) is dynamic — intended.
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // No children: protected content must not render (or fetch) without a session.
  if (!user) return <SessionGate />;
  return <AppShell user={user}>{children}</AppShell>;
}
