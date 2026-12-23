'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { ProjectDetail } from '@ai-chatbot/shared';
import { ModelPicker } from '@/components/chat/model-picker';
import { Button } from '@/components/ui/button';
import { apiErrorKey } from '@/lib/error-message';
import { useModels } from '@/lib/models';
import { useProjectActions } from '@/lib/projects';
import { Card } from './card';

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
      toast.error(tAll(apiErrorKey(err)));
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
