'use client';

import type { UseChatHelpers } from '@ai-sdk/react';
import { useEffect } from 'react';
import type { ChatMessage } from '@/libs/chatTransport';
import { againRequest, approveRequest } from '../libs/answerRequest';
import { addsNothing, cutToKept, decideCalls, settleAnswer } from '../libs/answerState';
import type { LastRequest, LiveState } from '../libs/liveState';
import { messageText } from '../libs/messageText';
import { useApprovals, type Decisions } from './useApprovals';

/**
 * Everything that is asked about the last answer without a new message: the decisions it waits
 * for, going on with it, a new one in its place, and stopping it.
 */
export function useAnswerRequests({
  live,
  chat: { messages, setMessages, sendMessage, regenerate, stop },
  busy,
  modelId,
  isUnsaved,
  onStart,
  onAsked,
  onDecided,
  onStopped,
  loadStored,
}: {
  live: LiveState;
  chat: Pick<
    UseChatHelpers<ChatMessage>,
    'messages' | 'setMessages' | 'sendMessage' | 'regenerate' | 'stop'
  >;
  /** An answer is being written. */
  busy: boolean;
  /** The model the next question goes to; null when there is none. */
  modelId: string | null;
  /** The server never confirmed the message. */
  isUnsaved(messageId: string): boolean;
  /** Before a request: what the last one left on screen goes. The id is of a message to confirm. */
  onStart(messageId: string | null, request: LastRequest | null): void;
  /** The model of a request, when it is not `modelId`. */
  onAsked(modelId: string): void;
  onDecided(): void;
  /** `known`: false when the server may not have taken the request at all. */
  onStopped(known: boolean): void;
  /** Shows what is stored; null when it could not be read. */
  loadStored(): Promise<ChatMessage[] | null>;
}) {
  // The callbacks of a request are made before `useChat` gives its messages out.
  useEffect(() => live.connect(setMessages), [live, setMessages]);

  const approvals = useApprovals({ answer: messages.at(-1), busy, onDecided: decide });
  const canAsk = !busy && modelId !== null;

  /** Every call the last answer waits with has a decision: the answer goes on. */
  function decide(decisions: Decisions) {
    const answer = messages.at(-1);
    if (busy || !answer) return;
    live.keepSnapshot(messages);
    onStart(null, null);
    // The model that wrote it goes on, whatever is picked now.
    onAsked(live.askModel(answer.metadata?.modelId));
    setMessages([...messages.slice(0, -1), decideCalls(answer, decisions)]);
    void sendMessage(undefined, { metadata: approveRequest(answer, decisions) });
    onDecided();
  }

  function regenerateLast() {
    if (!canAsk || approvals.waits) return;
    const last = messages.at(-1);
    // Never confirmed by the server: its last message may still be an earlier answer, which a
    // request for a new answer would replace. Send the message (or the edit) again instead.
    if (last?.role === 'user' && (live.edit || isUnsaved(last.id))) return resend(last);
    live.keepSnapshot(messages);
    onStart(null, { unanswered: last?.role === 'user' });
    if (last?.role !== 'assistant') {
      void regenerate();
      return;
    }
    const request = againRequest(last);
    if (request.continues) {
      // Not `regenerate`: that drops the answer. Without a message the stream goes on in it.
      setMessages([...messages.slice(0, -1), cutToKept(last, modelId)]);
      void sendMessage(undefined, { metadata: request });
      return;
    }
    // Of a pair both answers go: useChat drops everything from this message on.
    const pair = last.metadata?.compare?.id;
    const from = pair ? messages.find((m) => m.metadata?.compare?.id === pair) : last;
    void regenerate({ messageId: from?.id, metadata: request });
  }

  /**
   * The server may not have stored it (failed first send): send the same message again
   * under the same id, so a stored copy is reused instead of duplicated.
   */
  function resend(message: ChatMessage) {
    onStart(message.id, { unanswered: true });
    void sendMessage({
      text: messageText(message),
      messageId: message.id,
      metadata: message.metadata,
    });
  }

  function retry() {
    const last = messages.at(-1);
    if (!canAsk || !last) return;
    if (last.role === 'user') resend(last);
    else regenerateLast();
  }

  async function stopAnswer() {
    const last = messages.at(-1);
    if (last && live.waitsForDecision) {
      live.keepSnapshot(null);
      onStopped(false);
      await stop();
      // It may have been taken all the same. Unless that can be read, say what is not known.
      if ((await loadStored()) === null) {
        setMessages((now) => now.map((m) => (m.id === last.id ? settleAnswer(m, null) : m)));
      }
      return;
    }
    const kept = live.takeSnapshot();
    const old = kept?.at(-1);
    // Nothing of the new reply was received yet: the server keeps the old answer (it only
    // replaces it with a stopped reply that has text), so put it back instead of showing
    // an empty reply labelled "Đã dừng".
    const nothingReceived =
      last === undefined ||
      last.role === 'user' ||
      (last.id === old?.id ? addsNothing(old, last) : messageText(last) === '');
    const restorable = kept !== null && old?.role === 'assistant' && nothingReceived;
    if (!restorable) onStopped(true);
    await stop();
    if (restorable) setMessages(kept);
  }

  return { approvals, regenerateLast, retry, stopAnswer };
}
