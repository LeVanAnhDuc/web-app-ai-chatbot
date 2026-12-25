'use client';

import { CheckIcon, CopyIcon, RefreshCwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ProviderId } from '@ai-chatbot/shared';
import type { ChatErrorCode } from '../../libs/chatErrors';
import type { ChatMessage } from '@/libs/chatTransport';
import { answerBlocks, messageText } from '../../libs/messageText';
import { cn } from '@/libs/utils';
import { ErrorPanel } from '../ErrorPanel';
import { Markdown } from '../Markdown';
import { ThinkingDots } from '../ThinkingDots';
import { stepState, ToolStep } from '../ToolStep';
import { useCopy } from '../../hooks/useCopy';

// Static class strings so Tailwind sees them (the provider rail is the signature element).
const RAIL_CLASS: Record<ProviderId, string> = {
  gemini: 'bg-provider-gemini',
  groq: 'bg-provider-groq',
  openrouter: 'bg-provider-openrouter',
};

/** The 3px provider rule. Decorative: the model name is always written under the reply. */
export function Rail({ provider, streaming }: { provider: ProviderId | null; streaming: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-rail
      data-provider={provider ?? undefined}
      className={cn(
        'absolute inset-y-0 left-0 w-[3px] origin-top rounded-full',
        provider ? RAIL_CLASS[provider] : 'bg-muted-foreground',
        streaming && 'rail-draw',
      )}
    />
  );
}

export interface AssistantMessageProps {
  message: ChatMessage;
  /** Provider of the model that wrote it; null when that model left the catalogue. */
  provider: ProviderId | null;
  modelLabel: string;
  isLast: boolean;
  streaming: boolean;
  onRegenerate(): void;
  onRetry(): void;
  onSwitchModel?(): void;
  /** A live error to show under this reply (the provider that failed may differ from its writer). */
  failure?: { code: ChatErrorCode; provider: string; model?: string } | null;
  /** The reader pressed stop while this reply was running (stored replies carry `status`). */
  stopped?: boolean;
}

export function AssistantMessage({
  message,
  provider,
  modelLabel,
  isLast,
  streaming,
  onRegenerate,
  onRetry,
  onSwitchModel,
  failure,
  stopped,
}: AssistantMessageProps) {
  const t = useTranslations('chat');
  const tProviders = useTranslations('providers');
  const { copied, copy } = useCopy();

  const text = messageText(message);
  const blocks = answerBlocks(message);
  // Nothing on screen moves: no text is coming in, and no step says that it runs.
  const thinking =
    streaming &&
    blocks.at(-1)?.kind !== 'text' &&
    !blocks.some((b) => b.kind === 'tool' && stepState(b.part, streaming) === 'running');
  const status = message.metadata?.status;
  const providerLabel = provider ? tProviders(provider) : null;
  const metaLabel = providerLabel ? `${modelLabel} · ${providerLabel}` : modelLabel;

  const shownFailure: { code: ChatErrorCode; provider: string; model?: string } | null =
    failure ??
    (status === 'error'
      ? {
          code: message.metadata?.errorCode ?? 'PROVIDER_UNAVAILABLE',
          provider: providerLabel ?? modelLabel,
        }
      : null);
  const wasStopped = status === 'stopped' || stopped === true;
  const CopyIcon_ = copied ? CheckIcon : CopyIcon;

  return (
    <article
      data-role="assistant"
      data-message-id={message.id}
      tabIndex={-1}
      className="relative rounded-sm pl-4"
    >
      <Rail provider={provider} streaming={streaming} />
      <div className="space-y-2">
        {blocks.map((block, i) =>
          // Blocks are only ever added at the end.
          block.kind === 'text' ? (
            <Markdown key={i} text={block.text} />
          ) : (
            <ToolStep key={i} part={block.part} streaming={streaming} />
          ),
        )}
        {thinking && <ThinkingDots />}
      </div>

      {streaming ? (
        <p className="text-muted-foreground mt-1 text-xs">
          {t('answeringBy', { model: modelLabel })}
        </p>
      ) : (
        <>
          {shownFailure && (
            <ErrorPanel
              code={shownFailure.code}
              provider={shownFailure.provider}
              model={shownFailure.model}
              onRetry={onRetry}
              onSwitchModel={onSwitchModel}
            />
          )}
          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 text-xs">
            <span>{metaLabel}</span>
            {wasStopped && (
              <>
                <span aria-hidden="true">·</span>
                <span>{t('stopped')}</span>
              </>
            )}
            {text && (
              <button
                type="button"
                aria-label={t('copyReply')}
                onClick={() => copy(text)}
                className="hover:bg-accent inline-flex size-11 items-center justify-center rounded-md transition-colors duration-150"
              >
                <CopyIcon_ aria-hidden="true" className="size-4" />
              </button>
            )}
            {isLast && !shownFailure && (
              <button
                type="button"
                aria-label={t('regenerate')}
                onClick={onRegenerate}
                className="hover:bg-accent inline-flex size-11 items-center justify-center rounded-md transition-colors duration-150"
              >
                <RefreshCwIcon aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>
        </>
      )}
    </article>
  );
}
