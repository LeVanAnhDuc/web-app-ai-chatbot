import { DefaultChatTransport, type UIMessage } from 'ai';
import type {
  ApprovalRequestBody,
  AssistantMetadata,
  ChatRequestBody,
  UserMetadata,
} from '@ai-chatbot/shared';
import { API_URL, redirectToLogin, refreshOnce } from './api';

/**
 * A chat message as the server stores and streams it (assistant messages carry metadata).
 * A live stream only announces `modelId` (at `start`); `status` is known for stored messages
 * and for the ones the client builds itself, so here it is optional. A user message carries
 * the name of the skill it used; `skillId` only until a reload, for sending it (again).
 * `skillFrom`: an edit that keeps the skill of the message with that id, as it was stored.
 */
export type ChatMessage = UIMessage<
  Partial<AssistantMetadata> & UserMetadata & { skillId?: string; skillFrom?: string }
>;

/** What a request says of the files of its message. */
export const attachmentIds = (message: ChatMessage): string[] =>
  (message.metadata?.attachments ?? []).map(({ id }) => id);

/**
 * fetch with the same 401 handling as `apiFetch`: refresh the session once and retry
 * the identical request. The body is a string, so it can be sent twice. A failed
 * refresh sends the visitor to /login; the 401 response is still returned so the
 * transport raises its usual error.
 */
export const fetchWithRefresh: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  if (res.status !== 401) return res;
  if (await refreshOnce()) return fetch(input, init);
  redirectToLogin();
  return res;
};

/** The request was never made, so the server knows nothing of the message. */
export class NotSentError extends Error {}

/**
 * What a request does with the last answer, as `metadata` of `sendMessage` or `regenerate`:
 * decide about the calls it waits with, or write it again (`continues`: go on with it). The
 * version is the one the user was looking at.
 */
export type AnswerRequest =
  | ({ kind: 'approve' } & Pick<ApprovalRequestBody, 'messageId' | 'version' | 'decisions'>)
  | ({ kind: 'again' } & Required<Pick<ChatRequestBody, 'answerId' | 'answerVersion'>> &
      Pick<ChatRequestBody, 'continues'>);

/**
 * Transport for `useChat`. The server loads the history itself, so the request
 * carries only the newest user message (none when regenerating) — never the
 * `messages` array (design §5.4, FR-04).
 */
export function createChatTransport(opts: {
  conversationId: string;
  getModelId(): string;
  /** Whether another model may answer when that one fails (FR-34). */
  getFallback?(): boolean;
  /** Whether the AI may search the web (FR-35). */
  getWebSearch?(): boolean;
  isNew(): boolean;
  /** The project a new conversation is created in. */
  projectId?: string;
  /** Apps switched off before the conversation exists; asked once per request that may create it. */
  getPluginsOff?(): string[];
  /**
   * Something the answer depends on is still being saved: the request waits for it, and is
   * not made at all (`NotSentError`) when this resolves false.
   */
  ready?(): Promise<boolean>;
  /**
   * Edit: the sent message a submit replaces, the messages after it that go with it, and the
   * versions of the answers among them that used tools.
   * Until `onAccepted`; null for a plain send.
   */
  getEdit(): { target: string; removes: string[]; versions?: Record<string, string> } | null;
  /** The server took the request (HTTP 200): the message is stored, the answer is on its way. */
  onAccepted?(): void;
}): DefaultChatTransport<ChatMessage> {
  return new DefaultChatTransport<ChatMessage>({
    api: `${API_URL}/chat`,
    credentials: 'include',
    fetch: async (input, init) => {
      const res = await fetchWithRefresh(input, init);
      if (res.ok) opts.onAccepted?.();
      return res;
    },
    prepareSendMessagesRequest: async ({ messages, trigger, requestMetadata }) => {
      if (opts.ready && !(await opts.ready())) throw new NotSentError();
      const request = requestMetadata as AnswerRequest | undefined;
      if (request?.kind === 'approve') {
        const { messageId, version, decisions } = request;
        const body: ApprovalRequestBody = {
          conversationId: opts.conversationId,
          messageId,
          version,
          decisions,
        };
        return { api: `${API_URL}/chat/approvals`, body };
      }
      const body: ChatRequestBody = {
        conversationId: opts.conversationId,
        isNew: opts.isNew(),
        modelId: opts.getModelId(),
        // Going on is a submit without a message to useChat, which would drop the answer else.
        trigger: request ? 'regenerate-message' : trigger,
      };
      if (request) {
        body.answerId = request.answerId;
        body.answerVersion = request.answerVersion;
        if (request.continues) body.continues = true;
      }
      if (opts.getFallback?.()) body.fallback = true;
      // Going on is with what the answer was begun with.
      if (opts.getWebSearch && !body.continues) body.webSearch = opts.getWebSearch();
      if (body.isNew && opts.projectId) body.projectId = opts.projectId;
      const pluginsOff = body.isNew ? opts.getPluginsOff?.() : undefined;
      if (pluginsOff?.length) body.pluginsOff = pluginsOff;
      const last = messages[messages.length - 1];
      if (body.trigger === 'submit-message' && last?.role === 'user') {
        body.message = {
          id: last.id,
          role: 'user',
          parts: last.parts.flatMap((part) =>
            part.type === 'text' ? [{ type: 'text' as const, text: part.text }] : [],
          ),
        };
        const { skillId, skillFrom } = last.metadata ?? {};
        // The kept copy may differ from the skill of that id by now, which may even be gone.
        if (skillId && !skillFrom) body.skillId = skillId;
        const files = attachmentIds(last);
        if (files.length > 0) body.attachments = files;
        const edit = opts.getEdit();
        if (edit) {
          body.replaceFrom = edit.target;
          body.removes = edit.removes;
          if (edit.versions && Object.keys(edit.versions).length > 0) {
            body.versions = edit.versions;
          }
          if (skillFrom === edit.target) body.keepSkill = true;
        }
      }
      return { body };
    },
  });
}

/**
 * HTTP status of a failed `POST /chat` (the transport throws the response as an
 * error, JSON body as its message), or null when the error is not an HTTP failure.
 */
export function chatErrorStatus(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const status = (error as { statusCode?: unknown }).statusCode;
    if (typeof status === 'number') return status;
  }
  return null;
}
