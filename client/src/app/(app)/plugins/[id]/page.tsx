import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PluginView } from '@/views/PluginDetail';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('plugins') };
}

export default async function PluginPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PluginView key={id} id={id} />;
}
