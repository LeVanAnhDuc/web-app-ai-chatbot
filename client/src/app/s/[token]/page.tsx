import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { QueryProvider } from '@/contexts/QueryProvider';
import { SharedView } from '@/views/Shared';

/** Outside (app): there is no session. The address is the key, so it goes to nobody else. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return {
    title: t('shared'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function SharedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <QueryProvider>
      <SharedView token={token} />
    </QueryProvider>
  );
}
