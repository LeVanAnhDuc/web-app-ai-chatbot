'use client';

import { ArrowDownIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import type { ModelInfo, ProviderId } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import type { ChatErrorCode } from '@/lib/chat-errors';
import type { ChatMessage } from '@/lib/chat-transport';
import type { useOlderMessages } from '@/lib/older-messages';
import { useStickToBottom } from '@/lib/use-stick-to-bottom';
import { AssistantMessage, Rail } from './assistant-message';
import { ErrorPanel } from './error-panel';
import { OlderLoader } from './older-loader';
import { ThinkingDots } from './thinking-dots';
import { UserMessage } from './user-message';

export interface MessageListProps {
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
}

const STOPPED_ID = 'stopped-placeholder';

export function MessageList({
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
}: MessageListProps) {
  const t = useTranslations('chat');
  const { ref, atBottom, scrollToBottom } = useStickToBottom(
    messages,
    `${status}|${failure?.code ?? ''}|${stopped}`,
  );

  const last = messages.at(-1);
  // Sending always brings the new message into view, even if the reader had scrolled up.
  const lastUserId = last?.role === 'user' ? last.id : null;
  useEffect(() => {
    if (lastUserId) scrollToBottom();
  }, [lastUserId, scrollToBottom]);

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
              onRetry={older.retry}
            />
          )}
          {shown.map((m, i) => {
            if (m.role === 'user') {
              return (
                <div key={m.id} data-message-row>
                  <UserMessage message={m} />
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
              <div key={m.id} data-message-row>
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
