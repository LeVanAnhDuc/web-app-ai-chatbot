import type { ReactNode } from 'react';
import { AppShell } from '@/layouts/AppShell';
import { getCurrentUser } from '@/requests/server';

export default async function ChatLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // Without a session the (app) layout shows the SessionGate in place of this.
  return user && <AppShell user={user}>{children}</AppShell>;
}
