'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { refreshOnce } from '@/libs/api';

/** How long to wait for the server tree to pick up the refreshed session. */
const REFRESH_SETTLE_MS = 4000;

/**
 * Rendered by the (app) layout when the server found no valid access token.
 * The refresh cookie may still be good: try once, then re-render the server tree
 * (now with a fresh access token) or send the visitor to /login. If the refresh
 * succeeded but the server still sees no user (API down server-side, cookie not
 * readable) this component would stay mounted forever, so it times out into an
 * error state instead of spinning.
 */
export function SessionGate() {
  const t = useTranslations('app');
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const current = search ? `${pathname}?${search}` : pathname;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void refreshOnce().then((ok) => {
      if (cancelled) return;
      if (ok) {
        router.refresh();
        // One-shot: if we are still mounted when it fires, the refresh changed nothing.
        timer = setTimeout(() => setFailed(true), REFRESH_SETTLE_MS);
      } else {
        router.replace(`/login?next=${encodeURIComponent(current)}`);
      }
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [router, current, attempt]);

  if (failed) {
    return (
      <div className="grid min-h-dvh place-items-center p-[var(--space-lg)]">
        <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
          <p>{t('sessionFailed')}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              size="lg"
              onClick={() => {
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
            >
              {t('sessionRetry')}
            </Button>
            <Link
              href={`/login?next=${encodeURIComponent(current)}`}
              className="text-primary focus-visible:outline-ring inline-flex min-h-11 items-center px-3 font-medium underline-offset-4 hover:underline focus-visible:outline-2"
            >
              {t('sessionRelogin')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-dvh place-items-center">
      <Loader2
        role="status"
        aria-label={t('sessionChecking')}
        className="text-muted-foreground size-6 animate-spin motion-reduce:animate-none"
      />
    </div>
  );
}
