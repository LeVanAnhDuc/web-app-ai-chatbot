import { DefaultChatTransport, type UIMessage } from 'ai';
import type { AssistantMetadata, ChatRequestBody, UserMetadata } from '@ai-chatbot/shared';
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
 * Transport for `useChat`. The server loads the history itself, so the request
 * carries only the newest user message (none when regenerating) — never the
 * `messages` array (design §5.4, FR-04).
 */
export function createChatTransport(opts: {
  conversationId: string;
  getModelId(): string;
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
   * Edit: the sent message a submit replaces, and the messages after it that go with it.
   * Until `onAccepted`; null for a plain send.
   */
  getEdit(): { target: string; removes: string[] } | null;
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
    prepareSendMessagesRequest: async ({ messages, trigger }) => {
      if (opts.ready && !(await opts.ready())) throw new NotSentError();
      const body: ChatRequestBody = {
        conversationId: opts.conversationId,
        isNew: opts.isNew(),
        modelId: opts.getModelId(),
        trigger,
      };
      if (body.isNew && opts.projectId) body.projectId = opts.projectId;
      const pluginsOff = body.isNew ? opts.getPluginsOff?.() : undefined;
      if (pluginsOff?.length) body.pluginsOff = pluginsOff;
      const last = messages[messages.length - 1];
      if (trigger === 'submit-message' && last?.role === 'user') {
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
        const edit = opts.getEdit();
        if (edit) {
          body.replaceFrom = edit.target;
          body.removes = edit.removes;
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
