import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { UserView } from '@/components/admin/user-view';
import { getCurrentUser } from '@/requests/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('admin') };
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, getCurrentUser()]);
  // As in the admin layout: without a session the (app) layout shows the SessionGate.
  if (!user) return null;
  return <UserView key={id} id={id} currentUserId={user.id} />;
}
