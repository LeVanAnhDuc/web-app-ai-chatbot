import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CatalogPluginView } from '@/views/CatalogPlugin';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('plugins') };
}

export default async function CatalogPluginPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CatalogPluginView key={id} id={id} />;
}
