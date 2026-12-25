'use client';

import { PlusIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useContext } from 'react';
import { createPortal } from 'react-dom';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';
import { LoadState } from '@/components/LoadState';
import { Button } from '@/components/ui/button';
import { useProjectActions, useProjects } from '@/hooks/useProjects';
import { useLoadMore } from '@/hooks/useLoadMore';
import { ProjectDialog } from '@/components/ProjectDialog';
import { ProjectGrid } from './components/ProjectGrid';
import { useDialog } from '@/hooks/useDialog';

/** `/projects`: every project of the account, the last used first. */
export function ProjectsView() {
  const t = useTranslations('projects');
  const topBarSlot = useContext(TopBarSlotContext);
  const router = useRouter();
  const actions = useProjectActions();
  const dialog = useDialog();
  const query = useProjects();
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  const end = useLoadMore(hasNextPage && !isFetchingNextPage && !isFetchNextPageError, () =>
    fetchNextPage(),
  );

  // A project that moves up while paging can come twice: the first one wins.
  const seen = new Set<string>();
  const projects = (query.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (p) => !seen.has(p.id) && seen.add(p.id),
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">{t('title')}</span>,
          topBarSlot,
        )}
      <div className="mx-auto max-w-[760px] px-4 pt-5 pb-12 min-[700px]:px-6 min-[700px]:pt-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex-1 basis-60">
            <h1 className="text-lg font-semibold">{t('title')}</h1>
            <p className="text-muted-foreground mt-1 max-w-[62ch] text-sm">{t('lead')}</p>
          </div>
          <Button
            type="button"
            className="px-[18px]"
            onClick={(e) => dialog.open('open', e.currentTarget)}
          >
            <PlusIcon aria-hidden="true" />
            {t('create')}
          </Button>
        </div>

        {query.data === undefined ? (
          <LoadState
            failed={query.isError && !query.isFetching}
            message={t('loadFailed')}
            onRetry={() => void query.refetch()}
          />
        ) : projects.length === 0 ? (
          <div className="border-border mt-5 border-t py-8 text-center text-sm">
            <p className="font-medium">{t('empty')}</p>
            <p className="text-muted-foreground mt-1">{t('emptyHint')}</p>
          </div>
        ) : (
          <ProjectGrid projects={projects} />
        )}
        {(isFetchingNextPage || isFetchNextPageError) && (
          <LoadState
            failed={!isFetchingNextPage}
            message={t('loadFailed')}
            onRetry={() => void fetchNextPage()}
          />
        )}
        <div ref={end} aria-hidden="true" className="h-px" />
      </div>
      {dialog.shown && (
        <ProjectDialog
          onSubmit={async (draft) => {
            const project = await actions.create(draft);
            router.push(`/projects/${project.id}`);
          }}
          onClose={dialog.close}
        />
      )}
    </div>
  );
}
