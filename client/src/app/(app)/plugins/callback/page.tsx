import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PluginCallbackView } from '@/views/PluginCallback';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('plugins') };
}

export default function PluginCallbackPage() {
  return <PluginCallbackView />;
}
