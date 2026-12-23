import { DefaultChatTransport, type UIMessage } from 'ai';
import type { AssistantMetadata, ChatRequestBody } from '@ai-chatbot/shared';
import { API_URL, redirectToLogin, refreshOnce } from '@/lib/api';

/**
 * A chat message as the server stores and streams it (assistant messages carry metadata).
 * A live stream only announces `modelId` (at `start`); `status` is known for stored messages
 * and for the ones the client builds itself, so here it is optional.
 */
export type ChatMessage = UIMessage<Omit<AssistantMetadata, 'status'> & Partial<Pick<AssistantMetadata, 'status'>>>;

/**
 * fetch with the same 401 handling as `apiFetch`: refresh the session once and retry
 * the identical request. The body is a string, so it can be sent twice. A failed
 * refresh sends the visitor to /login; the 401 response is still returned so the
 * transport raises its usual error.
 */
const fetchWithRefresh: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  if (res.status !== 401) return res;
  if (await refreshOnce()) return fetch(input, init);
  redirectToLogin();
  return res;
};

/**
 * Transport for `useChat`. The server loads the history itself, so the request
 * carries only the newest user message (none when regenerating) — never the
 * `messages` array (design §5.4, FR-04).
 */
export function createChatTransport(opts: {
  conversationId: string;
  getModelId(): string;
  isNew(): boolean;
  /**
   * Edit: the sent message a submit replaces, and the newest message known to be stored
   * when the edit was made. Until `onAccepted`; null for a plain send.
   */
  getEdit(): { target: string; lastKnownId: string } | null;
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
    prepareSendMessagesRequest: ({ messages, trigger }) => {
      const body: ChatRequestBody = {
        conversationId: opts.conversationId,
        isNew: opts.isNew(),
        modelId: opts.getModelId(),
        trigger,
      };
      const last = messages[messages.length - 1];
      if (trigger === 'submit-message' && last?.role === 'user') {
        body.message = {
          id: last.id,
          role: 'user',
          parts: last.parts.flatMap((part) =>
            part.type === 'text' ? [{ type: 'text' as const, text: part.text }] : [],
          ),
        };
        const edit = opts.getEdit();
        if (edit) {
          body.replaceFrom = edit.target;
          body.lastKnownId = edit.lastKnownId;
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
