'use client';

import { CheckIcon, ChevronDownIcon, ChevronUpIcon, CopyIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ModelInfo } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import type { ChatMessage } from '@/libs/chatTransport';
import { messageText } from '../../libs/messageText';
import { canPick } from '../../hooks/useCompare';
import { cn } from '@/libs/utils';
import { Rail } from '../AssistantMessage';
import { ErrorPanel } from '../ErrorPanel';
import { Markdown } from '../Markdown';
import { ThinkingDots } from '../ThinkingDots';
import { useCopy } from '../../hooks/useCopy';

export interface ComparePairProps {
  answers: [ChatMessage, ChatMessage];
  models: ModelInfo[];
  /** At least one answer has not ended. */
  running: boolean;
  /** False when neither answer was kept, so there is nothing to choose. */
  pickable: boolean;
  /** The answer being picked right now. */
  picking: string | null;
  onPick(answer: ChatMessage): void;
  /** The picked answer as a normal reply; shown once there is one. */
  picked: ReactNode;
}

/** Two answers to one question: side by side until one is picked, then that one alone. */
export function ComparePair({
  answers,
  models,
  running,
  pickable,
  picking,
  onPick,
  picked,
}: ComparePairProps) {
  const t = useTranslations('chat');
  const [showOther, setShowOther] = useState(false);
  const otherId = useId();
  const root = useRef<HTMLDivElement | null>(null);
  const chosen = answers.find((m) => m.metadata?.compare?.picked)?.id ?? null;
  const other = chosen === null ? null : answers.find((m) => m.id !== chosen)!;

  // On a phone the answers are stacked. What happens to the first one - it grows, or it
  // collapses when the second is picked - must not move the second one under the reader.
  const tops = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const before = tops.current;
    const scroller = root.current?.closest<HTMLElement>('[data-chat-scroller]');
    if (!root.current || !scroller || (chosen !== null && before === null)) return;
    const start = root.current.offsetTop;
    const sides = [...root.current.querySelectorAll<HTMLElement>('[data-message-id]')];
    const now = new Map(sides.map((el) => [el.dataset.messageId ?? '', el.offsetTop - start]));
    tops.current = chosen === null ? now : null;
    if (before === null) return;
    // The answer being read: the last one that began in the upper half of the view.
    const middle = scroller.scrollTop + scroller.clientHeight / 2 - start;
    const read = chosen ?? [...before].findLast(([, top]) => top <= middle)?.[0];
    const was = read === undefined ? undefined : before.get(read);
    const is = read === undefined ? undefined : now.get(read);
    if (was !== undefined && is !== undefined && was !== is) scroller.scrollTop += is - was;
  });

  // The button that was pressed is gone. Unless something else took the focus, it goes to
  // the answer that was picked.
  const wasOpen = useRef(chosen === null);
  useLayoutEffect(() => {
    if (chosen === null || !wasOpen.current) return;
    wasOpen.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    root.current
      ?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(chosen)}"]`)
      ?.focus({ preventScroll: true });
  }, [chosen]);

  if (other) {
    const model = models.find((m) => m.id === other.metadata?.modelId);
    const Chevron = showOther ? ChevronUpIcon : ChevronDownIcon;
    return (
      <div ref={root}>
        {picked}
        <button
          type="button"
          aria-expanded={showOther}
          aria-controls={otherId}
          onClick={() => setShowOther((shown) => !shown)}
          className="text-muted-foreground hover:bg-accent ml-1 inline-flex min-h-11 max-w-full items-center gap-2 rounded-md px-3 text-left text-sm transition-colors duration-150"
        >
          <Chevron aria-hidden="true" className="size-4 shrink-0" />
          {t(showOther ? 'otherHide' : 'otherShow', {
            model: model?.label ?? other.metadata?.modelId ?? '',
          })}
        </button>
        <div id={otherId}>
          {showOther && <Answer answer={other} models={models} className="mt-2" />}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={root}
      role="group"
      aria-label={t('compareAnswers')}
      className="grid grid-cols-1 gap-6 min-[700px]:grid-cols-2"
    >
      {answers.map((m, side) => (
        <Answer
          key={side}
          answer={m}
          models={models}
          pick={
            pickable && (running || canPick(m))
              ? { disabled: running, busy: picking !== null, onPick: () => onPick(m) }
              : null
          }
        />
      ))}
    </div>
  );
}

function Answer({
  answer,
  models,
  pick = null,
  className,
}: {
  answer: ChatMessage;
  models: ModelInfo[];
  pick?: { disabled: boolean; busy: boolean; onPick(): void } | null;
  className?: string;
}) {
  const t = useTranslations('chat');
  const tProviders = useTranslations('providers');
  const { copied, copy } = useCopy();
  const nameId = useId();
  const text = messageText(answer);
  const { modelId, status, errorCode } = answer.metadata ?? {};
  const model = models.find((m) => m.id === modelId);
  const label = model?.label ?? modelId ?? '';
  const provider = model ? tProviders(model.provider) : null;
  const streaming = status === undefined;
  const CopyIcon_ = copied ? CheckIcon : CopyIcon;

  return (
    <article
      data-role="assistant"
      data-message-id={answer.id}
      tabIndex={-1}
      aria-labelledby={nameId}
      className={cn('relative flex min-w-0 flex-col rounded-sm pl-4', className)}
    >
      <Rail provider={model?.provider ?? null} streaming={streaming} />
      {text ? <Markdown text={text} /> : streaming ? <ThinkingDots /> : null}
      {status === 'error' && (
        <ErrorPanel code={errorCode ?? 'PROVIDER_UNAVAILABLE'} provider={provider ?? label} />
      )}
      {/* At the same height in both columns, however long the answers are. */}
      <div className="mt-auto flex flex-col items-start">
        <div className="text-muted-foreground mt-1 flex min-h-11 flex-wrap items-center gap-x-2 text-xs">
          <span id={nameId}>{provider ? `${label} · ${provider}` : label}</span>
          {status === 'stopped' && (
            <>
              <span aria-hidden="true">·</span>
              <span>{t('stopped')}</span>
            </>
          )}
          {text && !streaming && (
            <button
              type="button"
              aria-label={t('copyReply')}
              onClick={() => copy(text)}
              className="hover:bg-accent inline-flex size-11 items-center justify-center rounded-md transition-colors duration-150"
            >
              <CopyIcon_ aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
        {pick && (
          <Button
            type="button"
            variant="ghost"
            disabled={pick.disabled}
            // Not `disabled`: a pick that fails must find the focus where it was.
            aria-disabled={pick.busy || undefined}
            aria-describedby={nameId}
            onClick={() => !pick.busy && pick.onPick()}
            className="-ml-3 px-3"
          >
            <CheckIcon aria-hidden="true" />
            {t('pick')}
          </Button>
        )}
      </div>
    </article>
  );
}
