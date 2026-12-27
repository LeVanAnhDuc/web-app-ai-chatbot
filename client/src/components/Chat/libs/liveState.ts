import type { ChatMessage } from '@/libs/chatTransport';
import {
  declineWaiting,
  hasCalls,
  hasRunning,
  keepsOld,
  settleAnswer,
  waitingCalls,
} from './answerState';
import { storedErrorCode, type ChatErrorCode } from './chatErrors';

/** What a user message says and the skill it calls, kept until the server has it. */
export interface SentText {
  id: string;
  text: string;
  metadata?: ChatMessage['metadata'];
}

/** An edit the server has not accepted yet: every send still has to name what it replaces. */
export interface PendingEdit {
  target: string;
  /**
   * Every message after the target the user knew of when editing, stored or not. Retries
   * keep it: the server deletes nothing that is not listed (invariant 19).
   */
  removes: string[];
  /** Of those that are answers with tools: which state of them the user had seen. */
  versions: Record<string, string>;
  /** The edited message, then any typed after it while the edit was unconfirmed. */
  sent: SentText[];
  /** Unconfirmed texts the edit takes off the screen: given back if it does not happen. */
  dropped: SentText[];
  /** An attempt ended without an answer from the server, so it may have gone through. */
  uncertain: boolean;
  /** The server turned the first attempt down, or never got it: nothing was deleted. */
  refused: ChatErrorCode | 'NOT_SENT' | null;
  /** The models a QUOTA_EXCEEDED refusal named. */
  usedUp: string[];
}

/** The message a request just added, or whether a repeated one had no answer to replace. */
export type LastRequest = { added: SentText } | { unanswered: boolean };

/** Latest values the (build-once) transport and the useChat callbacks need to see. */
export class LiveState {
  modelId = '';
  /** Whether another model may answer (FR-34). */
  fallback = true;
  /** The model in the newest request; `modelId` follows the picker, also during a turn. */
  askedModelId = '';
  /** Whether the AI may search the web (FR-35). */
  webSearch = false;
  hooks: {
    onConversationActivity?(e: { id: string; title: string }): void;
    onStreamEnd?(id: string): void;
  } = {};
  private snapshot: ChatMessage[] | null = null;
  private urlSynced = false;
  private accepted = false;
  private pendingActivity: { id: string; title: string } | null = null;
  private pendingEdit: PendingEdit | null = null;
  private sendingId: string | null = null;
  /** The server took the newest request. */
  private taken = false;
  private failedWith: ChatErrorCode | null = null;
  /** What the newest request asked. */
  request: LastRequest | null = null;
  private setMessages: (change: (now: ChatMessage[]) => ChatMessage[]) => void = () => {};

  constructor(
    public isNew: boolean,
    private readonly inProject: boolean,
    private readonly startedNew: boolean = isNew,
  ) {}

  sync(
    { modelId, fallback, webSearch }: Pick<LiveState, 'modelId' | 'fallback' | 'webSearch'>,
    hooks: LiveState['hooks'],
  ): void {
    this.modelId = modelId;
    this.fallback = fallback;
    this.webSearch = webSearch;
    this.hooks = hooks;
  }

  /** For the callbacks of a request, which are made before `useChat` gives its messages out. */
  connect(setMessages: LiveState['setMessages']): void {
    this.setMessages = setMessages;
  }

  startRequest(request: LastRequest | null): void {
    this.request = request;
    this.taken = false;
    this.failedWith = null;
  }

  /** The server answered 200: what it does to the messages of before is done. */
  markTaken(): void {
    this.taken = true;
    // The decisions are made, so the boxes never come back.
    if (this.waitsForDecision) this.snapshot = null;
    this.setMessages(declineWaiting);
  }

  /** Decisions are on their way and the server has not taken them yet. */
  get waitsForDecision(): boolean {
    const old = this.snapshot?.at(-1);
    return old !== undefined && waitingCalls(old).length > 0;
  }

  markFailed(code: ChatErrorCode): void {
    this.failedWith = code;
  }

  /** The stream of `answer` ended here: it is shown as the server stored it. */
  endAnswer(answer: ChatMessage, how: { isError: boolean; isAbort: boolean }): void {
    if (!how.isError || (this.snapshot && !keepsOld(this.snapshot, answer))) this.snapshot = null;
    const cutOff = how.isError || how.isAbort || hasRunning(answer);
    if (!this.taken || !cutOff || !hasCalls(answer)) return;
    const code = storedErrorCode(this.failedWith);
    this.setMessages((now) => now.map((m) => (m.id === answer.id ? settleAnswer(m, code) : m)));
  }

  /** The model for a request that is being built. */
  askModel(modelId = this.modelId): string {
    this.askedModelId = modelId;
    return this.askedModelId;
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
      // component stays mounted, so useChat keeps its state and the stream. A project page
      // keeps its own entry: "back" returns to it.
      const url = `/c/${id}`;
      if (this.inProject) window.history.pushState(null, '', url);
      else window.history.replaceState(null, '', url);
    }
  }

  /** A send waiting for the server to accept it; replaced by the next send. */
  queueActivity(activity: { id: string; title: string }): void {
    this.pendingActivity = activity;
  }

  get edit(): PendingEdit | null {
    return this.pendingEdit;
  }

  setEdit(edit: PendingEdit | null): void {
    this.pendingEdit = edit;
  }

  /** Classifies a request that failed or was stopped while an edit was waiting. */
  failEdit(refused: PendingEdit['refused'], usedUp: string[] = []): void {
    if (!this.pendingEdit) return;
    if (refused !== null && !this.pendingEdit.uncertain) {
      this.pendingEdit.refused = refused;
      this.pendingEdit.usedUp = usedUp;
    } else this.pendingEdit.uncertain = true;
  }

  /** The user message now on its way; null for a regenerate. */
  setSending(messageId: string | null): void {
    this.sendingId = messageId;
  }

  /** The message that was on its way, once: null when the server already accepted it. */
  takeSending(): string | null {
    const messageId = this.sendingId;
    this.sendingId = null;
    return messageId;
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
