'use client';

import { XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ModelInfo, ModelUsage } from '@ai-chatbot/shared';
import { ModelPicker } from '@/components/ModelPicker';

/** The two models of the next question. Taking the other one's model swaps the two. */
export function ComparePickers({
  models,
  usage,
  withImage,
  value: [first, second],
  onChange,
  onOpen,
  onClose,
}: {
  models: ModelInfo[];
  usage?: ModelUsage[];
  withImage?: boolean;
  value: [ModelInfo, ModelInfo];
  onChange(ids: [string, string]): void;
  /** The menu of either one was opened. */
  onOpen(): void;
  onClose(): void;
}) {
  const t = useTranslations('chat');
  return (
    // Compact by its own width, not the screen's: beside a project's settings the column is
    // as narrow as a phone.
    <div className="@container w-full min-w-0">
      <div className="flex items-center justify-end gap-1.5 @min-[480px]:gap-0.5">
        <ModelPicker
          label={t('compareFirst')}
          models={models}
          usage={usage}
          withImage={withImage}
          value={first}
          onOpenChange={(open) => open && onOpen()}
          onChange={(id) => onChange([id, id === second.id ? first.id : second.id])}
        />
        <span className="text-muted-foreground hidden text-sm @min-[480px]:inline">
          {t('compareAnd')}
        </span>
        <ModelPicker
          label={t('compareSecond')}
          models={models}
          usage={usage}
          withImage={withImage}
          value={second}
          onOpenChange={(open) => open && onOpen()}
          onChange={(id) => onChange([id === first.id ? second.id : first.id, id])}
        />
        <button
          type="button"
          aria-label={t('compareOff')}
          onClick={onClose}
          className="text-muted-foreground hover:bg-accent inline-flex size-11 shrink-0 items-center justify-center rounded-md transition-colors duration-150"
        >
          <XIcon aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}
