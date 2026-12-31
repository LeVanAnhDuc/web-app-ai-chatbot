'use client';

import { ArrowDownIcon, RotateCcwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import {
  type AttachmentInfo,
  hasWrites,
  type ModelInfo,
  type ProviderId,
} from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import type { ChatErrorCode } from '../../libs/chatErrors';
import type { ChatMessage } from '@/libs/chatTransport';
import type { useOlderMessages } from '../../hooks/useOlderMessages';
import type { MessagePage } from '@/requests/conversations';
import type { Approvals } from '../../hooks/useApprovals';
import type { CompareFailure } from '../../hooks/useCompare';
import { useJumpToMessage } from '../../hooks/useJumpToMessage';
import { useStickToBottom } from '../../hooks/useStickToBottom';
import { cn } from '@/libs/utils';
import { AssistantMessage, Rail } from '../../components/AssistantMessage';
import { ComparePair } from '../../components/ComparePair';
import { ErrorPanel } from '../../components/ErrorPanel';
import { OlderLoader } from '../../components/OlderLoader';
import { ThinkingDots } from '../../components/ThinkingDots';
import { UserMessage } from '../../components/UserMessage';

export interface MessageListProps {
  id: string;
  /** Everything loaded, older pages included, oldest first. */
  messages: ChatMessage[];
  older: Pick<ReturnType<typeof useOlderMessages>, 'hasMore' | 'status' | 'loadMore' | 'retry'>;
  /** To name the answers: also those that cannot be chosen any more. */
  models: ModelInfo[];
  /** The model the next question goes to. */
  selected: ModelInfo | null;
  /** The model of the newest turn, whatever was picked since. */
  asked: ModelInfo | null;
  status: 'submitted' | 'streaming' | 'ready' | 'error';
  /** The reader pressed stop since the last send. */
  stopped: boolean;
  failure: { code: ChatErrorCode; provider: string; model: string } | null;
  onRegenerate(): void;
  onRetry(): void;
  /** Absent when there is no other model to send with. */
  onSwitchModel?(): void;
  /** The sent message being edited, with the text and skill its box opens on. */
  editing: { id: string; text: string; metadata?: ChatMessage['metadata'] } | null;
  canEdit(message: ChatMessage): boolean;
  onEdit(message: ChatMessage): void;
  onCancelEdit(): void;
  onSubmitEdit(text: string, keepSkill: boolean, files: AttachmentInfo[]): void;
  showAround(page: MessagePage, messageId: string): boolean;
  onJumpFailed(): void;
  compare: {
    running: boolean;
    /** The last question got no answer to pick; its two answers may still end the list. */
    failure: CompareFailure | null;
    picking: string | null;
    onPick(answer: ChatMessage): void;
    onRetry(): void;
  };
  approvals: Approvals;
  /** The conversation ends in a question that nothing is answering. */
  unanswered: boolean;
}

const STOPPED_ID = 'stopped-placeholder';

/** Under a question without an answer: why, unless that is said above, and "Thử lại". */
function AskAgain({ text, onRetry }: { text: string | null; onRetry(): void }) {
  const t = useTranslations('chat');
  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-sm">
      {text && <span>{text}</span>}
      <Button type="button" variant="ghost" onClick={onRetry} className={text ? '' : '-ml-1'}>
        <RotateCcwIcon aria-hidden="true" />
        {t('retry')}
      </Button>
    </div>
  );
}

export function MessageList({
  id,
  messages,
  older,
  models,
  selected,
  asked,
  status,
  stopped,
  failure,
  onRegenerate,
  onRetry,
  onSwitchModel,
  editing,
  canEdit,
  onEdit,
  onCancelEdit,
  onSubmitEdit,
  showAround,
  onJumpFailed,
  compare,
  approvals,
  unanswered,
}: MessageListProps) {
  const t = useTranslations('chat');
  const { ref, atBottom, scrollToBottom, scrollToElement, reveal, resume } = useStickToBottom(
    messages,
    `${status}|${failure?.code ?? ''}|${stopped}|${compare.failure !== null}`,
  );

  const last = messages.at(-1);
  // Sending always brings the new message into view, even if the reader had scrolled up.
  // Two answers appear together with their question.
  const question = compare.running ? messages.at(-3) : last;
  const lastUserId = question?.role === 'user' ? question.id : null;
  useEffect(() => {
    if (lastUserId) scrollToBottom();
  }, [lastUserId, scrollToBottom]);

  // The box is taller than the bubble it replaces. After the effect above, which would
  // otherwise leave the box behind when messages and box change together.
  const editingId = editing?.id ?? null;
  useEffect(() => {
    if (editingId === null) return;
    const row = ref.current?.querySelector<HTMLElement>('[data-editing]');
    if (row) reveal(row);
    return resume;
  }, [editingId, ref, reveal, resume]);

  // After the effect above, which would otherwise take the view back to the end.
  useJumpToMessage({
    id,
    messages,
    scroller: ref,
    scrollToElement,
    showAround,
    onFailed: onJumpFailed,
  });

  // Stopped before the first token: nothing was streamed, but the reader still needs to
  // see that it stopped and be able to regenerate.
  const shown: ChatMessage[] =
    stopped && last?.role === 'user' && status !== 'submitted' && asked
      ? [
          ...messages,
          {
            id: STOPPED_ID,
            role: 'assistant',
            parts: [],
            metadata: { modelId: asked.id, status: 'stopped' },
          },
        ]
      : messages;
  const editingAt = editing ? messages.findIndex((m) => m.id === editing.id) : -1;
  const lastShown = shown.at(-1);
  // Answers of a failed comparison are on screen but were not kept.
  const lost = compare.failure && last?.metadata?.compare ? 2 : 0;

  const waiting = status === 'submitted' && last?.role === 'user';
  const orphanFailure = failure !== null && lastShown?.role === 'user' && !waiting;

  function reply(m: ChatMessage, isLast: boolean) {
    // The server always sends the model id; the selected model is only a fallback.
    const modelId = m.metadata?.modelId ?? selected?.id;
    const model = models.find((x) => x.id === modelId);
    const provider: ProviderId | null = model?.provider ?? null;
    const chosen = m.metadata?.fallback?.from;
    return (
      <AssistantMessage
        message={m}
        provider={provider}
        modelLabel={model?.label ?? modelId ?? ''}
        insteadOf={chosen && (models.find((x) => x.id === chosen)?.label ?? chosen)}
        isLast={isLast}
        // Submitted with an answer at the end: that answer goes on.
        streaming={isLast && (status === 'streaming' || status === 'submitted')}
        approvals={approvals}
        stopped={isLast && stopped}
        failure={isLast ? failure : null}
        onRegenerate={onRegenerate}
        onRetry={onRetry}
        onSwitchModel={onSwitchModel}
      />
    );
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={ref} data-chat-scroller className="h-full overflow-y-auto [overflow-anchor:none]">
        <section
          aria-label={t('messages')}
          // A normal row is as wide as the 760px chat column; a pair may take 960px.
          className="mx-auto flex max-w-[960px] flex-col gap-6 px-4 py-6 [&>*]:mx-auto [&>*]:w-full [&>:not([data-wide])]:max-w-[728px]"
        >
          {older.hasMore && (
            <OlderLoader
              key={messages[0]?.id}
              scroller={ref}
              status={older.status}
              onNear={older.loadMore}
              onRetry={() => {
                // The button is about to go; the first message stays, right below it.
                ref.current
                  ?.querySelector<HTMLElement>('[data-message-id]')
                  ?.focus({ preventScroll: true });
                older.retry();
              }}
            />
          )}
          {shown.map((m, i) => {
            // Sending the edit deletes what follows it, so that is dimmed meanwhile.
            const rowClass = cn(
              'transition-opacity duration-150',
              editingAt !== -1 && i > editingAt && 'opacity-40',
            );
            if (m.role === 'user') {
              return (
                <div
                  key={m.id}
                  data-message-row
                  data-editing={i === editingAt ? '' : undefined}
                  className={rowClass}
                >
                  <UserMessage
                    message={m}
                    canEdit={canEdit(m)}
                    editing={
                      editing && i === editingAt
                        ? {
                            text: editing.text,
                            skillName: editing.metadata?.skillName ?? null,
                            files: editing.metadata?.attachments ?? [],
                            laterCount: messages.length - lost - 1 - i,
                            laterWrites: messages.slice(i + 1).some((x) => hasWrites(x.parts)),
                            disabled: selected === null,
                          }
                        : null
                    }
                    onEdit={() => onEdit(m)}
                    onCancelEdit={onCancelEdit}
                    onSubmitEdit={onSubmitEdit}
                  />
                </div>
              );
            }
            if (m.role !== 'assistant') return null;
            const pairId = m.metadata?.compare?.id;
            const second = pairId ? shown[i + 1] : undefined;
            const isPair = second !== undefined && second.metadata?.compare?.id === pairId;
            // Drawn together with the first one.
            if (pairId && !isPair && shown[i - 1]?.metadata?.compare?.id === pairId) return null;
            if (isPair) {
              const answers: [ChatMessage, ChatMessage] = [m, second];
              const chosen = answers.find((a) => a.metadata?.compare?.picked);
              const isEnd = i + 1 === shown.length - 1;
              return (
                <div
                  key={pairId}
                  data-message-row
                  data-wide={chosen ? undefined : ''}
                  className={rowClass}
                >
                  <ComparePair
                    answers={answers}
                    models={models}
                    running={isEnd && compare.running}
                    pickable={!(isEnd && compare.failure)}
                    picking={compare.picking}
                    onPick={compare.onPick}
                    picked={chosen ? reply(chosen, isEnd) : null}
                  />
                </div>
              );
            }
            return (
              <div key={m.id} data-message-row className={rowClass}>
                {reply(m, i === shown.length - 1)}
              </div>
            );
          })}
          {waiting && (
            <div className="relative pl-4">
              <Rail provider={asked?.provider ?? null} streaming />
              <ThinkingDots />
              <p className="text-muted-foreground mt-1 text-xs">
                {asked ? t('answeringBy', { model: asked.label }) : t('answering')}
              </p>
            </div>
          )}
          {compare.failure &&
            (compare.failure.code ? (
              <div>
                <ErrorPanel code={compare.failure.code} provider="" onRetry={compare.onRetry} />
              </div>
            ) : (
              <AskAgain
                text={compare.failure.stopped ? t('stopped') : null}
                onRetry={compare.onRetry}
              />
            ))}
          {unanswered && <AskAgain text={t('unanswered')} onRetry={onRetry} />}
          {orphanFailure && failure && (
            <div>
              <ErrorPanel
                code={failure.code}
                provider={failure.provider}
                model={failure.model}
                onRetry={onRetry}
                onSwitchModel={onSwitchModel}
              />
            </div>
          )}
        </section>
      </div>
      {!atBottom && (
        <Button
          type="button"
          variant="outline"
          onClick={scrollToBottom}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full"
        >
          <ArrowDownIcon aria-hidden="true" />
          {t('scrollToBottom')}
        </Button>
      )}
    </div>
  );
}
