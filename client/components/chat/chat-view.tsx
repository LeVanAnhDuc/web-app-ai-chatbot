'use client';

import { useChat } from '@ai-sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { makeTitle } from '@ai-chatbot/shared';
import { TopBarSlotContext } from '@/components/app/top-bar-slot';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { chatErrorCode } from '@/lib/chat-errors';
import { registerChatStop } from '@/lib/chat-stops';
import { chatErrorStatus, createChatTransport, type ChatMessage } from '@/lib/chat-transport';
import { messageText } from '@/lib/message-text';
import { useModels, useSelectedModel } from '@/lib/models';
import { markRateLimited } from '@/lib/rate-limited-models';
import { skillsKey } from '@/lib/skills';
import { useConversationTitle } from '@/lib/use-conversation-title';
import { Composer, type ComposerHandle, type SkillRef } from './composer';
import { ConversationGone } from './conversation-gone';
import { MessageList } from './message-list';
import { ModelPicker } from './model-picker';
import { ProviderDot } from './provider-dot';
import { Suggestions } from './suggestions';

export interface ChatViewProps {
  id: string;
  initialMessages: ChatMessage[];
  initialTitle: string | null;
  /** True for `/`: the conversation does not exist until the first message is sent. */
  isNew: boolean;
  /** Hook for part 3 (history list). Called when a message is sent. */
  onConversationActivity?(e: { id: string; title: string }): void;
  /** Hook for part 3. Called when an assistant response has finished streaming. */
  onStreamEnd?(id: string): void;
}

/** Latest values the (build-once) transport and the useChat callbacks need to see. */
class LiveState {
  modelId = '';
  hooks: Pick<ChatViewProps, 'onConversationActivity' | 'onStreamEnd'> = {};
  private snapshot: ChatMessage[] | null = null;
  private urlSynced = false;
  private accepted = false;
  private pendingActivity: { id: string; title: string } | null = null;

  constructor(
    public isNew: boolean,
    private readonly startedNew: boolean = isNew,
  ) {}

  sync(modelId: string, hooks: LiveState['hooks']): void {
    this.modelId = modelId;
    this.hooks = hooks;
  }

  /**
   * The server answered 200 and started the stream, so the conversation exists. Never
   * called for a failed request: a first send that failed before the server stored
   * anything must be retried as new (isNew:false would 404). Staying `isNew` too long
   * is safe, the server accepts isNew:true for a conversation the user already owns.
   * Also the moment a new chat's URL becomes /c/<id>: a failed first send leaves it at /.
   */
  markAccepted(id: string): void {
    this.isNew = false;
    this.accepted = true;
    // Part 3 hears about a send only now: a rejected one never reaches the history list.
    const activity = this.pendingActivity;
    this.pendingActivity = null;
    if (activity) this.hooks.onConversationActivity?.(activity);
    if (this.startedNew && !this.urlSynced) {
      this.urlSynced = true;
      // Not a navigation: the App Router follows the native history call and this
      // component stays mounted, so useChat keeps its state and the stream.
      window.history.replaceState(null, '', `/c/${id}`);
    }
  }

  /** A send waiting for the server to accept it; replaced by the next send. */
  queueActivity(activity: { id: string; title: string }): void {
    this.pendingActivity = activity;
  }

  /** Messages as they were before a regenerate started, to restore if it fails. */
  keepSnapshot(messages: ChatMessage[] | null): void {
    this.snapshot = messages;
  }

  /** The kept messages, once; null when there is nothing to restore. */
  takeSnapshot(): ChatMessage[] | null {
    const kept = this.snapshot;
    this.snapshot = null;
    return kept;
  }

  get hasBeenAccepted(): boolean {
    return this.accepted;
  }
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
  const tProviders = useTranslations('providers');
  const tErrors = useTranslations('errors');
  const qc = useQueryClient();
  const composer = useRef<ComposerHandle>(null);
  const topBarSlot = useContext(TopBarSlotContext);
  const { models, status: modelsStatus, retry: retryModels } = useModels();
  const [selected, selectModel] = useSelectedModel(models);
  const [title, setTitle] = useConversationTitle(id, initialTitle);
  const [stopped, setStopped] = useState(false);
  const [failedModelId, setFailedModelId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Set when the error panel opened the picker: the model that failed. Picking another
  // one then resends (FR-07); closing the picker with no change drops it.
  const resendFrom = useRef<string | null>(null);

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

  const { messages, sendMessage, regenerate, stop, setMessages, clearError, status, error } =
    useChat<ChatMessage>({
      id,
      messages: initialMessages,
      transport,
      onError: (e) => {
        setFailedModelId(live.modelId);
        // The model is flagged so the picker can warn about it for a minute (FR-05).
        if (chatErrorCode(e) === 'PROVIDER_RATE_LIMITED') markRateLimited(live.modelId);
      },
      // ai 7 also calls onFinish for failed requests and aborts (flags say which).
      onFinish: ({ isError, isAbort }) => {
        if (!isError && !isAbort) live.markAccepted(id);
        if (!isError) live.keepSnapshot(null);
        // A request that failed before streaming changed nothing on the server.
        if (live.hasBeenAccepted || isAbort) live.hooks.onStreamEnd?.(id);
      },
    });

  // The sidebar's delete dialog stops this conversation's stream before deleting it.
  useEffect(() => registerChatStop(id, () => stop()), [id, stop]);

  // First chunk received: the server accepted the request (covers a stream that is
  // later stopped or errors, so a stopped chat is no longer new).
  useEffect(() => {
    if (status === 'streaming') live.markAccepted(id);
  }, [status, live, id]);

  // A failed regenerate must not cost the reader the answer they had: the server keeps the
  // old row, so put it back on screen; the error panel then shows under it.
  useEffect(() => {
    if (!error) return;
    const kept = live.takeSnapshot();
    if (kept) setMessages(kept);
  }, [error, live, setMessages]);

  // CHAT_DUPLICATE: this message already has its stored answer (another tab, or a retry
  // that did reach the server). Nothing to retry; show what is stored instead (design 5.3).
  // If loading the stored answer fails, the normal error panel (with retry) takes over.
  const [reloadFailedFor, setReloadFailedFor] = useState<unknown>(null);
  const duplicate =
    error !== undefined && chatErrorCode(error) === 'CHAT_DUPLICATE' && reloadFailedFor !== error;
  useEffect(() => {
    if (!duplicate) return;
    let cancelled = false;
    apiFetch<{ messages: ChatMessage[] }>(`/conversations/${encodeURIComponent(id)}`)
      .then((res) => {
        if (cancelled) return;
        setMessages(res.messages);
        clearError();
      })
      .catch(() => {
        if (!cancelled) setReloadFailedFor(error);
      });
    return () => {
      cancelled = true;
    };
  }, [duplicate, error, id, setMessages, clearError]);

  // SKILL_NOT_FOUND: the skill was deleted since the list was loaded, and the server stored
  // nothing. Take the message back into the box instead of leaving one that cannot be retried.
  const skillGone = error !== undefined && chatErrorCode(error) === 'SKILL_NOT_FOUND';
  const titledBySend = useRef(false);
  useEffect(() => {
    if (!skillGone) return;
    const last = messages.at(-1);
    if (last?.role === 'user') {
      setMessages(messages.slice(0, -1));
      composer.current?.restore(messageText(last));
    }
    if (titledBySend.current) setTitle(null);
    clearError();
    toast.error(tErrors('SKILL_NOT_FOUND'));
    void qc.invalidateQueries({ queryKey: skillsKey });
    // Runs once per error: clearError ends it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skillGone]);

  // Announce completion once instead of per token (the reply text is not a live region).
  const busy = status === 'submitted' || status === 'streaming';
  const [wasBusy, setWasBusy] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  if (busy !== wasBusy) {
    setWasBusy(busy);
    setAnnouncement(busy ? t('answering') : error || stopped ? '' : t('answered'));
  }

  const canSend = !busy && selected !== null;

  function send(text: string, skill: SkillRef | null = null) {
    const clean = text.trim();
    if (!canSend || clean === '') return;
    const chatTitle = title ?? makeTitle(clean);
    titledBySend.current = title === null;
    if (title === null) setTitle(chatTitle);
    live.keepSnapshot(null);
    setStopped(false);
    setFailedModelId(null);
    live.queueActivity({ id, title: chatTitle });
    void sendMessage({
      text: clean,
      metadata: skill ? { skillName: skill.name, skillId: skill.id } : undefined,
    });
  }

  function regenerateLast() {
    if (!canSend) return;
    const last = messages.at(-1);
    live.keepSnapshot(messages);
    setStopped(false);
    setFailedModelId(null);
    void regenerate(last?.role === 'assistant' ? { messageId: last.id } : undefined);
  }

  function retry() {
    const last = messages.at(-1);
    if (!canSend || !last) return;
    if (last.role === 'user') {
      // The server may not have stored it (failed first send): send the same message
      // again under the same id, so a stored copy is reused instead of duplicated.
      setStopped(false);
      setFailedModelId(null);
      void sendMessage({
        text: messageText(last),
        messageId: last.id,
        metadata: last.metadata,
      });
    } else {
      regenerateLast();
    }
  }

  async function stopAnswer() {
    const last = messages.at(-1);
    const kept = live.takeSnapshot();
    // Nothing of the new reply was received yet: the server keeps the old answer (it only
    // replaces it with a stopped reply that has text), so put it back instead of showing
    // an empty reply labelled "Đã dừng".
    const nothingReceived = last === undefined || last.role === 'user' || messageText(last) === '';
    const restorable = kept !== null && kept.at(-1)?.role === 'assistant' && nothingReceived;
    if (!restorable) setStopped(true);
    await stop();
    if (restorable) setMessages(kept);
  }

  /** "Gửi bằng model khác": open the picker, and resend once another model is picked. */
  function switchModelAndResend() {
    resendFrom.current = selected?.id ?? null;
    setPickerOpen(true);
  }

  // `live.modelId` is synced by an effect declared above, so by the time this one runs
  // the request already carries the picked model.
  const selectedId = selected?.id ?? null;
  useEffect(() => {
    const from = resendFrom.current;
    if (from === null) return;
    if (selectedId !== null && selectedId !== from) {
      resendFrom.current = null;
      retry();
    } else if (!pickerOpen) {
      resendFrom.current = null;
    }
    // retry() reads the render's messages/status; it is deliberately not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, pickerOpen]);

  const picker =
    modelsStatus === 'error' ? (
      <span className="flex items-center gap-2 text-sm">
        <span className="text-destructive">{t('modelsError')}</span>
        <Button type="button" variant="ghost" onClick={retryModels}>
          {t('retry')}
        </Button>
      </span>
    ) : (
      <ModelPicker
        models={models}
        value={selected}
        onChange={selectModel}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
      />
    );

  if (chatErrorStatus(error) === 404) return <ConversationGone />;

  const failedModel = models.find((m) => m.id === (failedModelId ?? selected?.id));
  const failure = error && !duplicate && !skillGone
    ? {
        code: chatErrorCode(error),
        provider: failedModel ? tProviders(failedModel.provider) : '',
      }
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">{title}</span>,
          topBarSlot,
        )}
      <div role="status" className="sr-only">
        {announcement}
      </div>
      {messages.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full max-w-[760px] flex-col items-center justify-center gap-6 px-4 py-6">
            <div className="flex flex-col items-center gap-2 text-center">
              <h1 className="text-xl font-semibold">{tApp('greeting')}</h1>
              {selected && (
                <p className="text-muted-foreground flex items-center gap-2 text-sm">
                  <ProviderDot provider={selected.provider} />
                  {t('usingModel', { model: selected.label })}
                </p>
              )}
            </div>
            <Suggestions onPick={(text) => send(text)} />
          </div>
        </div>
      ) : (
        <MessageList
          messages={messages}
          models={models}
          selected={selected}
          status={status}
          stopped={stopped}
          failure={failure}
          onRegenerate={regenerateLast}
          onRetry={retry}
          onSwitchModel={switchModelAndResend}
        />
      )}
      <div className="shrink-0 px-2 pb-1 min-[700px]:px-6 min-[700px]:pb-2">
        <Composer
          ref={composer}
          onSend={send}
          onStop={() => void stopAnswer()}
          streaming={busy}
          disabled={selected === null}
          belowSlot={picker}
          menuItems={[]}
        />
      </div>
    </div>
  );
}
