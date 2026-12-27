import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NewChat } from '@/views/NewChat';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('newChat') };
}

export default function Home() {
  return <NewChat />;
}
