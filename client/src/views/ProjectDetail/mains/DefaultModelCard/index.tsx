'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { ProjectDetail } from '@ai-chatbot/shared';
import { ModelPicker } from '@/components/ModelPicker';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/libs/api';
import { apiErrorKey, errorKey } from '@/libs/errorMessage';
import { useModels } from '@/hooks/useModels';
import { useProjectActions } from '@/hooks/useProjects';
import { Card } from '../../components/Card';

/** The model a new conversation of this project starts on. */
export function DefaultModelCard({ project }: { project: ProjectDetail }) {
  const t = useTranslations('projects');
  const tAll = useTranslations();
  const { save } = useProjectActions();
  const { models, status, retry } = useModels();
  // A stored model that is no longer offered counts as none (the chat skips it too).
  const value = models.find((m) => m.id === project.defaultModelId) ?? null;

  async function pick(id: string) {
    try {
      await save(project.id, { defaultModelId: id });
    } catch (err) {
      const refused = err instanceof ApiError && err.body?.fields?.defaultModelId;
      toast.error(tAll(refused ? errorKey(refused) : apiErrorKey(err)));
      // It was switched off since the list was read (FR-49).
      if (refused) retry();
    }
  }

  return (
    <Card title={t('defaultModel')}>
      {status === 'error' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-destructive">{tAll('chat.modelsError')}</span>
          <Button type="button" variant="ghost" onClick={retry}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        status === 'ready' && (
          <>
            <div className="-ml-3 flex">
              <ModelPicker models={models} value={value} onChange={(id) => void pick(id)} />
            </div>
            {value === null && (
              <p className="text-muted-foreground pr-2">{t('defaultModelHint')}</p>
            )}
          </>
        )
      )}
    </Card>
  );
}
