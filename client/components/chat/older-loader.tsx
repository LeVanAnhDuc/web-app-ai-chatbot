'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type RefObject } from 'react';
import { Button } from '@/components/ui/button';

/** How far above the visible part older messages start loading. */
const NEAR_TOP = '400px 0px 0px 0px';

export interface OlderLoaderProps {
  scroller: RefObject<HTMLElement | null>;
  status: 'idle' | 'loading' | 'error';
  onNear(): void;
  onRetry(): void;
}

/**
 * The line above the first message while older ones exist. It always takes its 44px, so
 * starting to load moves nothing.
 */
export function OlderLoader({ scroller, status, onNear, onRetry }: OlderLoaderProps) {
  const t = useTranslations('chat');
  const line = useRef<HTMLDivElement | null>(null);

  // Watching starts over after every page: an observer only reports changes, and a short
  // page can leave the line in range.
  useEffect(() => {
    if (status !== 'idle' || !line.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onNear();
      },
      { root: scroller.current, rootMargin: NEAR_TOP },
    );
    observer.observe(line.current);
    return () => observer.disconnect();
  }, [status, scroller, onNear]);

  return (
    <div
      ref={line}
      role="status"
      data-older-loader
      className="text-muted-foreground flex min-h-11 items-center justify-center gap-2.5 text-sm"
    >
      {status === 'loading' && (
        <>
          <Loader2
            aria-hidden="true"
            className="text-primary size-4 animate-spin motion-reduce:animate-none"
          />
          {t('olderLoading')}
        </>
      )}
      {status === 'error' && (
        <>
          {t('olderFailed')}
          <Button type="button" variant="ghost" onClick={onRetry}>
            {t('retry')}
          </Button>
        </>
      )}
    </div>
  );
}
