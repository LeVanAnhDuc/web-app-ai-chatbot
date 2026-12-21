import { getTranslations } from 'next-intl/server';

// Placeholder until the app shell lands (Task 9).
export default async function Home() {
  const t = await getTranslations('meta');
  return (
    <main className="flex min-h-dvh items-center justify-center p-[var(--space-lg)]">
      <h1 className="text-lg font-semibold">{t('title')}</h1>
    </main>
  );
}
