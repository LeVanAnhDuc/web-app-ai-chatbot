'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { SharedChat, SharedPage } from '@/components/Chat';
import { BrandMark } from '@/components/BrandMark';
import { Tag } from '@/components/Tag';
import { Button, buttonVariants } from '@/components/ui/button';
import { sharedKey } from '@/constants/queryKeys';
import { useFormats } from '@/hooks/useFormats';
import { ApiError } from '@/libs/api';
import { getShared } from '@/requests/shares';

/** `/s/:token`: what a link shows, to anyone (FR-54). */
export function SharedView({ token }: { token: string }) {
  const t = useTranslations('share');
  const { formatDateTime } = useFormats();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: sharedKey(token),
    queryFn: () => getShared(token),
    retry: (count, err) => count < 1 && !(err instanceof ApiError && err.status === 404),
    // It changes only when its owner shares it again; a page that runs must not start over.
    staleTime: Infinity,
    refetchOnReconnect: false,
  });
  const gone = error instanceof ApiError && error.status === 404;

  return (
    <div className="flex h-dvh flex-col">
      <header className="border-border bg-background flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <Link
          href="/"
          aria-label={t('home')}
          className="focus-visible:outline-ring flex h-11 shrink-0 items-center rounded-sm focus-visible:outline-2"
        >
          <BrandMark />
        </Link>
        {data && (
          <>
            <h1 className="min-w-0 flex-1 truncate text-sm font-medium">
              {data.title || t('untitled')}
            </h1>
            <Tag>{t('readOnly')}</Tag>
          </>
        )}
      </header>
      <main className="flex min-h-0 flex-1 flex-col">
        {data ? (
          <>
            <p className="text-muted-foreground border-border shrink-0 border-b px-4 py-2 text-xs">
              {data.kind === 'page'
                ? t('pageNote')
                : t('visitorNote', { time: formatDateTime(data.sharedAt) })}
            </p>
            {data.kind === 'page' ? (
              <SharedPage shared={data} />
            ) : (
              <SharedChat token={token} chat={data} />
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6">
            {!error || isFetching ? (
              <p role="status" className="text-muted-foreground text-sm">
                {t('loading')}
              </p>
            ) : (
              <div className="flex max-w-sm flex-col items-center gap-4 text-center">
                <h1 className="text-xl font-semibold">{t(gone ? 'goneTitle' : 'failedTitle')}</h1>
                <p className="text-muted-foreground text-sm">
                  {t(gone ? 'goneBody' : 'failedBody')}
                </p>
                {gone ? (
                  <Link href="/" className={buttonVariants({ size: 'lg' })}>
                    {t('home')}
                  </Link>
                ) : (
                  <Button type="button" size="lg" onClick={() => void refetch()}>
                    {t('retry')}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
