'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { refreshOnce } from '@/lib/api';

/**
 * Rendered by the (app) layout when the server found no valid access token.
 * The refresh cookie may still be good: try once, then re-render the server tree
 * (now with a fresh access token) or send the visitor to /login.
 */
export function SessionGate() {
  const t = useTranslations('app');
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    let cancelled = false;
    void refreshOnce().then((ok) => {
      if (cancelled) return;
      if (ok) {
        router.refresh();
      } else {
        const current = search ? `${pathname}?${search}` : pathname;
        router.replace(`/login?next=${encodeURIComponent(current)}`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [router, pathname, search]);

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
