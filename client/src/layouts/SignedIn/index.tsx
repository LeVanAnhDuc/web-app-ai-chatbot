'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { QueryProvider } from '@/contexts/QueryProvider';

/** Around every page of an account: what was loaded survives a change of shell. */
export function SignedIn({ children }: { children: ReactNode }) {
  const t = useTranslations('app');
  return (
    <QueryProvider>
      {children}
      <Toaster containerAriaLabel={t('notifications')} />
    </QueryProvider>
  );
}
