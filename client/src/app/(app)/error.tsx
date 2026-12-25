'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

/** A page under (app) failed to render: say so and offer a retry. */
export default function AppError({ error, reset }: { error: Error; reset: () => void }) {
  const t = useTranslations('app');
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="flex flex-1 items-center justify-center p-[var(--space-lg)]">
      <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-xl font-semibold">{t('errorTitle')}</h1>
        <p className="text-muted-foreground text-sm">{t('errorBody')}</p>
        <Button type="button" size="lg" onClick={reset}>
          {t('sessionRetry')}
        </Button>
      </div>
    </div>
  );
}
