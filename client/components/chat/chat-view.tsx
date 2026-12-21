'use client';

import { useChat } from '@ai-sdk/react';
import { SendHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useContext, useEffect, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { makeTitle } from '@ai-chatbot/shared';
import { TopBarSlotContext } from '@/components/app/top-bar-slot';
import { Button } from '@/components/ui/button';
import { chatErrorStatus, createChatTransport, type ChatMessage } from '@/lib/chat-transport';
import { useModels, useSelectedModel } from '@/lib/models';
import { useConversationTitle } from '@/lib/use-conversation-title';
import { ConversationGone } from './conversation-gone';
import { ModelPicker } from './model-picker';

export interface ChatViewProps {
  id: string;
  initialMessages: ChatMessage[];
  initialTitle: string | null;
  /** True for `/`: the conversation does not exist until the first message is sent. */
  isNew: boolean;
  /** Hook for part 3 (history list). Called when a message is sent. */
  onConversationActivity?(e: { id: string; title: string; isNew: boolean }): void;
  /** Hook for part 3. Called when an assistant response has finished streaming. */
  onStreamEnd?(id: string): void;
}

/** Latest values the (build-once) transport and the useChat callbacks need to see. */
class LiveState {
  modelId = '';
  hooks: Pick<ChatViewProps, 'onConversationActivity' | 'onStreamEnd'> = {};
  private urlSynced = false;

  constructor(public isNew: boolean) {}

  sync(modelId: string, hooks: LiveState['hooks']): void {
    this.modelId = modelId;
    this.hooks = hooks;
  }

  private accepted = false;

  /**
   * The server answered 200 and started the stream, so the conversation exists. Never
   * called for a failed request: a first send that failed before the server stored
   * anything must be retried as new (isNew:false would 404). Staying `isNew` too long
   * is safe, the server accepts isNew:true for a conversation the user already owns.
   */
  markAccepted(): void {
    this.isNew = false;
    this.accepted = true;
  }

  get hasBeenAccepted(): boolean {
    return this.accepted;
  }

  /** True exactly once: the URL is moved to /c/<id> a single time. */
  claimUrlSync(): boolean {
    if (this.urlSynced) return false;
    this.urlSynced = true;
    return true;
  }
}

function textOf(message: ChatMessage): string {
  return message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
}

export function ChatView({
  id,
  initialMessages,
  initialTitle,
  isNew,
  onConversationActivity,
  onStreamEnd,
}: ChatViewProps) {
  const t = useTranslations('chat');
  const tApp = useTranslations('app');
  const topBarSlot = useContext(TopBarSlotContext);
  const { models } = useModels();
  const [selected, selectModel] = useSelectedModel(models);
  const [title, setTitle] = useConversationTitle(id, initialTitle);
  const [draft, setDraft] = useState('');

  // The transport is built once and reads the latest values from this mutable box, so a
  // model change or the end of the first exchange never rebuilds it (that would reset
  // useChat). Only effects and event handlers write to it.
  const [live] = useState(() => new LiveState(isNew));
  useEffect(() => {
    live.sync(selected?.id ?? '', { onConversationActivity, onStreamEnd });
  });

  const [transport] = useState(() =>
    createChatTransport({
      conversationId: id,
      getModelId: () => live.modelId,
      isNew: () => live.isNew,
    }),
  );

  const { messages, sendMessage, status, error } = useChat<ChatMessage>({
    id,
    messages: initialMessages,
    transport,
    // ai 7 also calls onFinish for failed requests and aborts (flags say which).
    onFinish: ({ isError, isAbort }) => {
      if (!isError && !isAbort) live.markAccepted();
      // A request that failed before streaming changed nothing on the server.
      if (live.hasBeenAccepted || isAbort) live.hooks.onStreamEnd?.(id);
    },
  });

  // First chunk received: the server accepted the request (covers a stream that is
  // later stopped or errors, so a stopped chat is no longer new).
  useEffect(() => {
    if (status === 'streaming') live.markAccepted();
  }, [status, live]);

  if (chatErrorStatus(error) === 404) return <ConversationGone />;

  const busy = status === 'submitted' || status === 'streaming';
  const canSend = !busy && selected !== null && draft.trim() !== '';

  function send() {
    const text = draft.trim();
    if (!canSend) return;
    const wasNew = live.isNew;
    const chatTitle = title ?? makeTitle(text);
    if (title === null) setTitle(chatTitle);
    if (wasNew && live.claimUrlSync()) {
      // Not a navigation: the App Router follows the native history call and this
      // component stays mounted, so useChat keeps its state and the stream.
      window.history.replaceState(null, '', `/c/${id}`);
    }
    live.hooks.onConversationActivity?.({ id, title: chatTitle, isNew: wasNew });
    void sendMessage({ text });
    setDraft('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  const picker = (
    <ModelPicker models={models} value={selected} onChange={selectModel} />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {topBarSlot &&
        createPortal(
          <>
            <span className="truncate text-sm font-medium max-[699px]:hidden">{title}</span>
            <div className="mx-auto min-[700px]:hidden">{picker}</div>
          </>,
          topBarSlot,
        )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-[760px] flex-col gap-4 px-4 py-4">
          {messages.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <h1 className="text-xl font-semibold">{tApp('greeting')}</h1>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                data-role={m.role}
                className={m.role === 'user' ? 'bg-primary-tint ml-auto max-w-[80%] rounded-lg px-4 py-2' : ''}
              >
                {textOf(m)}
              </div>
            ))
          )}
        </div>
      </div>
      <div className="shrink-0 px-2 pb-2">
        <div className="border-input bg-surface mx-auto flex max-w-[760px] flex-col rounded-xl border py-2 pr-2 pl-4">
          <textarea
            aria-label={t('composerLabel')}
            placeholder={t('composerPlaceholder')}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            className="max-h-48 min-h-[26px] resize-none bg-transparent leading-[26px] outline-none"
          />
          <div className="mt-1 flex items-center justify-between">
            <div className="hidden min-[700px]:block">{picker}</div>
            <Button
              type="button"
              size="icon"
              aria-label={t('send')}
              disabled={!canSend}
              onClick={send}
              className="ml-auto rounded-full"
            >
              <SendHorizontal aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
