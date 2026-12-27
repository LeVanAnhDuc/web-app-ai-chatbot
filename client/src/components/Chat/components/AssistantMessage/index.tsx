'use client';

import { CheckIcon, CopyIcon, RefreshCwIcon, RotateCcwIcon, ShuffleIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment } from 'react';
import { canContinue, hasWrites, type ProviderId } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import type { Approvals } from '../../hooks/useApprovals';
import { isWaiting, stepInfo, waitingCalls } from '../../libs/answerState';
import type { ChatErrorCode } from '../../libs/chatErrors';
import type { ChatMessage } from '@/libs/chatTransport';
import { answerBlocks, messageText, type AnswerBlock } from '../../libs/messageText';
import { AnswerIdContext } from '../../libs/artifactCards';
import { cn } from '@/libs/utils';
import { ApprovalBox } from '../ApprovalBox';
import { ErrorPanel } from '../ErrorPanel';
import { ReadAloudButton } from '../ReadAloudButton';
import { LostConnection } from '../LostConnection';
import { Markdown } from '../Markdown';
import { ThinkingDots } from '../ThinkingDots';
import { stepState, ToolStep } from '../ToolStep';
import { DocumentCard } from '../DocumentCard';
import { madeDocuments } from '../../libs/madeDocuments';
import { webSources } from '../../libs/webSources';
import { Sources } from '../Sources';
import { useCopy } from '@/hooks/useCopy';

// Static class strings so Tailwind sees them (the provider rail is the signature element).
const RAIL_CLASS: Record<ProviderId, string> = {
  gemini: 'bg-provider-gemini',
  groq: 'bg-provider-groq',
  openrouter: 'bg-provider-openrouter',
  cloudflare: 'bg-provider-cloudflare',
  vaaya: 'bg-provider-vaaya',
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
  /** The model that was chosen, when this one stood in for it. */
  insteadOf?: string;
  isLast: boolean;
  streaming: boolean;
  onRegenerate(): void;
  onRetry(): void;
  onSwitchModel?(): void;
  /** A live error to show under this reply (the provider that failed may differ from its writer). */
  failure?: { code: ChatErrorCode; provider: string; model?: string } | null;
  /** The reader pressed stop while this reply was running (stored replies carry `status`). */
  stopped?: boolean;
  /** For the calls the last answer waits with. */
  approvals?: Approvals;
}

/** The first use of each app that turned out to have lost its connection: that is said once. */
function firstLost(blocks: AnswerBlock[]): Set<AnswerBlock> {
  const seen = new Set<string>();
  return new Set(
    blocks.filter((block) => {
      if (block.kind !== 'tool') return false;
      const { outcome, pluginId, plugin } = stepInfo(block.part);
      const app = pluginId ?? plugin ?? '';
      if (outcome !== 'needs_auth' || seen.has(app)) return false;
      seen.add(app);
      return true;
    }),
  );
}

export function AssistantMessage({
  message,
  provider,
  modelLabel,
  insteadOf,
  isLast,
  streaming,
  onRegenerate,
  onRetry,
  onSwitchModel,
  failure,
  stopped,
  approvals,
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
  const sources = streaming || !text ? [] : webSources(message);
  const fallbackCode = message.metadata?.fallback?.code;
  const waiting = isLast && !streaming ? waitingCalls(message) : [];
  const waits = waiting.length > 0;
  const lost = firstLost(blocks);
  const documents = madeDocuments(message);
  // What it did stays done: "Thử lại" goes on after it.
  const goesOn = isLast && status !== undefined && canContinue({ status, parts: message.parts });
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
      {insteadOf && (
        <p className="text-muted-foreground mb-2 flex items-start gap-2 text-xs">
          <ShuffleIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {t(
            fallbackCode === 'PROVIDER_RATE_LIMITED' || fallbackCode === 'PROVIDER_TIMEOUT'
              ? `fallback.${fallbackCode}`
              : 'fallback.PROVIDER_UNAVAILABLE',
            { from: insteadOf, by: modelLabel },
          )}
        </p>
      )}
      <div className="space-y-2">
        {blocks.map((block, i) => {
          // Blocks are only ever added at the end.
          if (block.kind === 'text') {
            return (
              <AnswerIdContext key={i} value={message.id}>
                <Markdown text={block.text} />
              </AnswerIdContext>
            );
          }
          const { part } = block;
          if (waits && approvals && isWaiting(part)) {
            return (
              <ApprovalBox
                key={i}
                call={part}
                several={waiting.length > 1}
                choice={approvals.choices.get(part.toolCallId)}
                onChoose={(approved) => approvals.choose(part.toolCallId, approved)}
              />
            );
          }
          if (lost.has(block)) {
            const { plugin, pluginId } = stepInfo(part);
            return <LostConnection key={i} name={plugin ?? t('step.app')} pluginId={pluginId} />;
          }
          const made = documents.get(part);
          return (
            <Fragment key={i}>
              <ToolStep part={part} streaming={streaming} />
              {made && <DocumentCard result={made} />}
            </Fragment>
          );
        })}
        {thinking && <ThinkingDots />}
      </div>

      {streaming ? (
        <p className="text-muted-foreground mt-1 text-xs">
          {t('answeringBy', { model: modelLabel })}
        </p>
      ) : (
        <>
          {sources.length > 0 && <Sources pages={sources} />}
          {shownFailure && (
            <ErrorPanel
              code={shownFailure.code}
              provider={shownFailure.provider}
              model={shownFailure.model}
              title={
                waits && shownFailure.code === 'MODEL_UNAVAILABLE'
                  ? t('approval.modelGone')
                  : undefined
              }
              // The box is the way to try again; anything else would drop what waits.
              onRetry={waits ? undefined : onRetry}
              onSwitchModel={waits ? undefined : onSwitchModel}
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
            {text && <ReadAloudButton id={message.id} text={text} />}
            {goesOn && !shownFailure && (
              <Button type="button" variant="ghost" onClick={onRetry}>
                <RotateCcwIcon aria-hidden="true" />
                {t('retry')}
              </Button>
            )}
            {isLast && !shownFailure && !goesOn && !waits && !hasWrites(message.parts) && (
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
