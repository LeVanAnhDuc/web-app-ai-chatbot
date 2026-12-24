import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AdminView } from '@/components/admin/admin-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('admin') };
}

export default function AdminPage() {
  return <AdminView />;
}
