import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('newChat') };
}

// Empty new-chat view. The composer arrives in part 2.
export default async function Home() {
  const t = await getTranslations('app');
  return (
    <div className="flex flex-1 items-center justify-center p-[var(--space-lg)]">
      <h1 className="text-xl font-semibold">{t('greeting')}</h1>
    </div>
  );
}
