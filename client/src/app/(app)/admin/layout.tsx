import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ConsoleShell } from '@/layouts/ConsoleShell';
import { getCurrentUser } from '@/requests/server';

/** Every /admin page is a 404 for other accounts. The API checks the role on each request. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // Without a session the (app) layout shows the SessionGate in place of this.
  if (!user) return null;
  if (user.role !== 'admin') notFound();
  return (
    <ConsoleShell area="admin" user={user}>
      {children}
    </ConsoleShell>
  );
}
