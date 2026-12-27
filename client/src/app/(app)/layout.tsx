import type { ReactNode } from 'react';
import { SessionGate } from '@/layouts/SessionGate';
import { SignedIn } from '@/layouts/SignedIn';
import { getCurrentUser } from '@/requests/server';

// Reads cookies, so every route under (app) is dynamic — intended.
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // No children: protected content must not render (or fetch) without a session.
  if (!user) return <SessionGate />;
  return <SignedIn>{children}</SignedIn>;
}
