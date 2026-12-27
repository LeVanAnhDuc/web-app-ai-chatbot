import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ConsoleShell } from '@/layouts/ConsoleShell';
import { SessionGate } from '@/layouts/SessionGate';
import { getCurrentUser } from '@/requests/server';

/** Every /admin page is a 404 for other accounts. The API checks the role on each request. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // Coming from another part of the app, Next does not render the (app) layout again.
  if (!user) return <SessionGate />;
  if (user.role !== 'admin') notFound();
  return (
    <ConsoleShell area="admin" user={user}>
      {children}
    </ConsoleShell>
  );
}
