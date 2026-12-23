'use client';

import { useTranslations } from 'next-intl';
import { useContext } from 'react';
import { createPortal } from 'react-dom';
import { TopBarSlotContext } from '@/components/app/top-bar-slot';
import { LoadState } from '@/components/settings/load-state';
import { ApiError } from '@/lib/api';
import { useProject } from '@/lib/projects';
import { DefaultModelCard } from './default-model-card';
import { DocumentsCard } from './documents-card';
import { InstructionsCard } from './instructions-card';
import { ProjectGone } from './project-gone';
import { ProjectHeader } from './project-header';

/** `/projects/<id>`. */
export function ProjectView({ id }: { id: string }) {
  const t = useTranslations('projects');
  const topBarSlot = useContext(TopBarSlotContext);
  const query = useProject(id);
  const project = query.data;

  if (query.error instanceof ApiError && query.error.status === 404) return <ProjectGone />;
  if (!project) {
    return (
      <div className="mx-auto w-full max-w-[1100px] px-4 min-[700px]:px-6">
        <LoadState
          failed={query.isError && !query.isFetching}
          message={t('projectLoadFailed')}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">{project.name}</span>,
          topBarSlot,
        )}
      <div className="mx-auto grid max-w-[1100px] gap-x-8 px-4 pt-5 pb-10 min-[700px]:px-6 min-[700px]:pt-7 lg:grid-cols-[minmax(0,1fr)_320px] lg:pt-8">
        <ProjectHeader project={project} />
        <div className="mt-6 min-w-0 lg:mt-0">
          <InstructionsCard project={project} />
          <DocumentsCard project={project} />
          <DefaultModelCard project={project} />
        </div>
      </div>
    </div>
  );
}
