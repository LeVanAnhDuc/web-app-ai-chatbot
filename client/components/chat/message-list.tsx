'use client';

import { ArrowDownIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import type { ModelInfo, ProviderId } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import type { ChatErrorCode } from '@/lib/chat-errors';
import type { ChatMessage } from '@/lib/chat-transport';
import type { MessagePage, useOlderMessages } from '@/lib/older-messages';
import { useJumpToMessage } from '@/lib/use-jump-to-message';
import { useStickToBottom } from '@/lib/use-stick-to-bottom';
import { cn } from '@/lib/utils';
import { AssistantMessage, Rail } from './assistant-message';
import { ErrorPanel } from './error-panel';
import { OlderLoader } from './older-loader';
import { ThinkingDots } from './thinking-dots';
import { UserMessage } from './user-message';

export interface MessageListProps {
  id: string;
  /** Everything loaded, older pages included, oldest first. */
  messages: ChatMessage[];
  older: Pick<ReturnType<typeof useOlderMessages>, 'hasMore' | 'status' | 'loadMore' | 'retry'>;
  models: ModelInfo[];
  /** The model the next reply will come from (rail colour while waiting). */
  selected: ModelInfo | null;
  status: 'submitted' | 'streaming' | 'ready' | 'error';
  /** The reader pressed stop since the last send. */
  stopped: boolean;
  failure: { code: ChatErrorCode; provider: string } | null;
  onRegenerate(): void;
  onRetry(): void;
  onSwitchModel(): void;
  /** The sent message being edited, with the text and skill its box opens on. */
  editing: { id: string; text: string; metadata?: ChatMessage['metadata'] } | null;
  canEdit(message: ChatMessage): boolean;
  onEdit(message: ChatMessage): void;
  onCancelEdit(): void;
  onSubmitEdit(text: string, keepSkill: boolean): void;
  showAround(page: MessagePage, messageId: string): boolean;
  onJumpFailed(): void;
}

const STOPPED_ID = 'stopped-placeholder';

export function MessageList({
  id,
  messages,
  older,
  models,
  selected,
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
}: MessageListProps) {
  const t = useTranslations('chat');
  const { ref, atBottom, scrollToBottom, scrollToElement, reveal, resume } = useStickToBottom(
    messages,
    `${status}|${failure?.code ?? ''}|${stopped}`,
  );

  const last = messages.at(-1);
  // Sending always brings the new message into view, even if the reader had scrolled up.
  const lastUserId = last?.role === 'user' ? last.id : null;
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
    stopped && last?.role === 'user' && status !== 'submitted' && selected
      ? [
          ...messages,
          {
            id: STOPPED_ID,
            role: 'assistant',
            parts: [],
            metadata: { modelId: selected.id, status: 'stopped' },
          },
        ]
      : messages;
  const editingAt = editing ? messages.findIndex((m) => m.id === editing.id) : -1;
  const lastShown = shown.at(-1);

  const waiting = status === 'submitted' && last?.role === 'user';
  const orphanFailure = failure !== null && lastShown?.role === 'user' && !waiting;

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={ref} data-chat-scroller className="h-full overflow-y-auto [overflow-anchor:none]">
        <section
          aria-label={t('messages')}
          className="mx-auto flex max-w-[760px] flex-col gap-6 px-4 py-6"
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
                            laterCount: messages.length - 1 - i,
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
            const isLast = i === shown.length - 1;
            // The server always sends the model id; the selected model is only a fallback.
            const modelId = m.metadata?.modelId ?? selected?.id;
            const model = models.find((x) => x.id === modelId);
            const provider: ProviderId | null = model?.provider ?? null;
            return (
              <div key={m.id} data-message-row className={rowClass}>
                <AssistantMessage
                  message={m}
                  provider={provider}
                  modelLabel={model?.label ?? modelId ?? ''}
                  isLast={isLast}
                  streaming={isLast && status === 'streaming'}
                  stopped={isLast && stopped}
                  failure={isLast ? failure : null}
                  onRegenerate={onRegenerate}
                  onRetry={onRetry}
                  onSwitchModel={onSwitchModel}
                />
              </div>
            );
          })}
          {waiting && (
            <div className="relative pl-4">
              <Rail provider={selected?.provider ?? null} streaming />
              <ThinkingDots />
              <p className="text-muted-foreground mt-1 text-xs">
                {selected ? t('answeringBy', { model: selected.label }) : t('answering')}
              </p>
            </div>
          )}
          {orphanFailure && failure && (
            <ErrorPanel
              code={failure.code}
              provider={failure.provider}
              onRetry={onRetry}
              onSwitchModel={onSwitchModel}
            />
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
