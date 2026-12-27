import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { UserView } from '@/views/AdminUser';
import { SessionGate } from '@/layouts/SessionGate';
import { getCurrentUser } from '@/requests/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('admin') };
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, getCurrentUser()]);
  // As in the admin layout, which stays when only the page changes.
  if (!user) return <SessionGate />;
  return <UserView key={id} id={id} currentUserId={user.id} />;
}
