'use client';

import { AlertCircleIcon, ArrowLeftRightIcon, RotateCcwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { ChatErrorCode } from '@/lib/chat-errors';

export interface ErrorPanelProps {
  code: ChatErrorCode;
  /** Display label of the provider that failed ("Gemini"), used inside the ICU title. */
  provider: string;
  /** Without it there is no such button, e.g. on one of two compared answers. */
  onRetry?(): void;
  onSwitchModel?(): void;
}

/** Sending the same thing again cannot succeed: the reader has to change the message or model. */
const NOT_RETRYABLE: ReadonlySet<ChatErrorCode> = new Set([
  'MESSAGE_EMPTY',
  'MESSAGE_TOO_LONG',
  'MODEL_UNAVAILABLE',
  'VALIDATION_FAILED',
]);

/** Inline, under the failed reply (MASTER "Error panel"): what happened, what to do. */
export function ErrorPanel({ code, provider, onRetry, onSwitchModel }: ErrorPanelProps) {
  const t = useTranslations();
  const retry = !NOT_RETRYABLE.has(code) && onRetry;
  const switchModel = code.startsWith('PROVIDER_') && onSwitchModel;
  // The body says what the buttons do.
  const hasBody = (retry || switchModel) && t.has(`errorBodies.${code}`);

  return (
    <div
      role="alert"
      className="bg-destructive-tint border-destructive my-3 max-w-[72ch] rounded-md border-l p-4"
    >
      <p className="text-destructive flex items-start gap-2 text-sm font-medium">
        <AlertCircleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>{t(`errors.${code}`, { provider })}</span>
      </p>
      {hasBody && <p className="mt-1 text-sm">{t(`errorBodies.${code}`)}</p>}
      {(retry || switchModel) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {retry && (
            <Button type="button" variant="ghost" onClick={retry}>
              <RotateCcwIcon aria-hidden="true" />
              {t('chat.retry')}
            </Button>
          )}
          {switchModel && (
            <Button type="button" variant="ghost" onClick={switchModel}>
              <ArrowLeftRightIcon aria-hidden="true" />
              {t('chat.switchModel')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
