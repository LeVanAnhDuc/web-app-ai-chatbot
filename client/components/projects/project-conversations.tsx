'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import { ConversationRow } from '@/components/app/conversation-row';
import { LoadState } from '@/components/settings/load-state';
import { useConversations } from '@/lib/conversations';
import { refreshProjects } from '@/lib/projects';
import { dayLabel } from '@/lib/search';
import { useLoadMore } from '@/lib/use-load-more';

/** The conversations of one project, newest first; the sidebar does not list them. */
export function ProjectConversations({ projectId }: { projectId: string }) {
  const t = useTranslations('projects');
  const tApp = useTranslations('app');
  const tSearch = useTranslations('search');
  const locale = useLocale();
  const headingId = useId();
  const qc = useQueryClient();
  const query = useConversations(projectId);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  const end = useLoadMore(hasNextPage && !isFetchingNextPage && !isFetchNextPageError, () =>
    fetchNextPage(),
  );

  // A bump or a page shifting under paging can yield the same id twice: first one wins.
  const seen = new Set<string>();
  const items = (query.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (item) => !seen.has(item.id) && seen.add(item.id),
  );
  const now = new Date();
  const words = { today: tApp('groupToday'), yesterday: tSearch('yesterday') };

  return (
    <section aria-labelledby={headingId} data-conversations="" className="min-w-0">
      {/* Takes the focus when the row that had it is deleted. */}
      <h2
        id={headingId}
        tabIndex={-1}
        data-after-delete=""
        className="text-muted-foreground pt-6 pb-1 text-xs outline-none"
      >
        {t('conversations')}
      </h2>
      {query.data === undefined ? (
        <LoadState
          failed={query.isError && !query.isFetching}
          message={t('conversationsLoadFailed')}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <p className="text-muted-foreground py-2 text-sm">{t('noConversations')}</p>
      ) : (
        <ul>
          {items.map((item) => (
            <ConversationRow
              key={item.id}
              item={item}
              active={false}
              day={dayLabel(item.lastMessageAt, now, locale, words)}
              onDeleted={() => refreshProjects(qc)}
            />
          ))}
        </ul>
      )}
      {(isFetchingNextPage || isFetchNextPageError) && (
        <LoadState
          failed={!isFetchingNextPage}
          message={t('conversationsLoadFailed')}
          onRetry={() => void fetchNextPage()}
        />
      )}
      <div ref={end} aria-hidden="true" className="h-px" />
    </section>
  );
}
