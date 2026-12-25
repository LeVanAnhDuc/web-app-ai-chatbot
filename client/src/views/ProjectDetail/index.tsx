'use client';

import { useTranslations } from 'next-intl';
import { LoadState } from '@/components/LoadState';
import { ApiError } from '@/libs/api';
import { useProject } from '@/hooks/useProjects';
import { ProjectChat } from './mains/ProjectChat';
import { ProjectGone } from './components/ProjectGone';

/** `/projects/<id>`. */
export function ProjectView({ id }: { id: string }) {
  const t = useTranslations('projects');
  const query = useProject(id);

  if (query.error instanceof ApiError && query.error.status === 404) return <ProjectGone />;
  if (!query.data) {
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
  return <ProjectChat project={query.data} />;
}
