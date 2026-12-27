import type { ReactNode } from 'react';
import { ConsoleShell } from '@/layouts/ConsoleShell';
import { getCurrentUser } from '@/requests/server';

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // Without a session the (app) layout shows the SessionGate in place of this.
  return (
    user && (
      <ConsoleShell area="settings" user={user}>
        {children}
      </ConsoleShell>
    )
  );
}
