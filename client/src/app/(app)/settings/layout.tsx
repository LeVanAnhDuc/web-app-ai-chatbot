import type { ReactNode } from 'react';
import { ConsoleShell } from '@/layouts/ConsoleShell';
import { SessionGate } from '@/layouts/SessionGate';
import { getCurrentUser } from '@/requests/server';

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // Coming from another part of the app, Next does not render the (app) layout again.
  if (!user) return <SessionGate />;
  return (
    <ConsoleShell area="settings" user={user}>
      {children}
    </ConsoleShell>
  );
}
