import type { ReactNode } from 'react';
import { AppShell } from '@/layouts/AppShell';
import { SessionGate } from '@/layouts/SessionGate';
import { getCurrentUser } from '@/requests/server';

export default async function ChatLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // Coming from another part of the app, Next does not render the (app) layout again.
  if (!user) return <SessionGate />;
  return <AppShell user={user}>{children}</AppShell>;
}
