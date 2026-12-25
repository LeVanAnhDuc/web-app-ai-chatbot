import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PluginsView } from '@/views/Plugins';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('plugins') };
}

export default function PluginsPage() {
  return <PluginsView />;
}
