'use client';

import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useConversations } from '@/hooks/useConversations';
import { groupByDay } from '@/libs/dayGroups';
import { ConversationRow } from '@/components/ConversationRow';

const MINUTE = 60_000;

function Skeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="flex flex-col gap-1">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          data-testid="conversation-skeleton"
          className="flex h-11 items-center px-3 motion-safe:animate-pulse"
        >
          <div className="bg-muted h-3 w-3/4 rounded-sm" />
        </div>
      ))}
    </div>
  );
}

function Failed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('app');
  return (
    <div className="flex flex-col items-start gap-1 px-3 py-2">
      <p className="text-muted-foreground text-sm">{t('historyLoadFailed')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="text-primary hover:bg-ghost-hover focus-visible:outline-ring -mx-2 inline-flex h-11 items-center rounded-sm px-2 text-sm font-medium focus-visible:outline-2"
      >
        {t('historyRetry')}
      </button>
    </div>
  );
}

/** The sidebar history: day-grouped, newest first, loads the next page when the end scrolls into view. */
export function ConversationList({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations('app');
  // The desktop sidebar and the drawer are both mounted: heading ids must not collide.
  const uid = useId();
  const pathname = usePathname();
  const openId = pathname.startsWith('/c/') ? pathname.slice(3).split('/')[0] : null;
  const query = useConversations();
  const { data, isPending, isError, isFetchNextPageError, hasNextPage, isFetchingNextPage } = query;
  const { fetchNextPage, refetch } = query;

  // Day boundaries move while the tab stays open: re-evaluate once a minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), MINUTE);
    return () => clearInterval(timer);
  }, []);

  const groups = useMemo(() => {
    // A bump or a page shifting under paging can yield the same id twice: first one wins.
    const seen = new Set<string>();
    const items = (data?.pages.flatMap((p) => p.items) ?? []).filter(
      (item) => !seen.has(item.id) && seen.add(item.id),
    );
    return groupByDay(items, now);
  }, [data, now]);

  const sentinel = useRef<HTMLDivElement>(null);
  const canLoadMore = hasNextPage && !isFetchingNextPage && !isFetchNextPageError;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !canLoadMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void fetchNextPage();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [canLoadMore, fetchNextPage]);

  if (isPending) return <Skeleton label={t('historyLoading')} />;
  if (isError && !data) return <Failed onRetry={() => void refetch()} />;
  if (groups.length === 0) {
    return <p className="text-muted-foreground px-3 py-2 text-sm">{t('emptyHistory')}</p>;
  }

  const headings = { today: t('groupToday'), last7: t('groupLast7'), older: t('groupOlder') };
  return (
    <div className="flex flex-col gap-2">
      {groups.map(({ group, items }) => (
        <section key={group} aria-labelledby={`${uid}-${group}`}>
          <h3 id={`${uid}-${group}`} className="text-muted-foreground px-3 pt-2 pb-1 text-xs">
            {headings[group]}
          </h3>
          <ul className="flex flex-col gap-0.5">
            {items.map((item) => (
              <ConversationRow
                key={item.id}
                item={item}
                active={item.id === openId}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        </section>
      ))}
      {isFetchingNextPage ? <Skeleton label={t('historyLoading')} /> : null}
      {isFetchNextPageError ? <Failed onRetry={() => void fetchNextPage()} /> : null}
      <div ref={sentinel} aria-hidden="true" className="h-px" />
    </div>
  );
}
