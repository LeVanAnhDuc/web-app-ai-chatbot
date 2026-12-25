'use client';

import type { UseChatHelpers } from '@ai-sdk/react';
import { useEffect, useEffectEvent, useState } from 'react';
import { chatErrorStatus, type ChatMessage } from '@/libs/chatTransport';
import { againRequest, approveRequest } from '../libs/answerRequest';
import { addsNothing, anyWaits, cutToKept, decideCalls, settleAnswer } from '../libs/answerState';
import { isRefusal } from '../libs/chatErrors';
import type { LastRequest, LiveState, SentText } from '../libs/liveState';
import { messageText } from '../libs/messageText';
import { useApprovals, type Decisions } from './useApprovals';

/** How long the stored conversation may take to come before it counts as not readable. */
const STORED_WITHIN_MS = 10_000;

/**
 * Everything that is asked about the last answer without a new message: the decisions it waits
 * for, going on with it, a new one in its place, and stopping it. Also what becomes of the
 * waiting calls when a new message did not get through.
 */
export function useAnswerRequests({
  live,
  chat: { messages, setMessages, sendMessage, regenerate, stop, clearError },
  running,
  error,
  modelId,
  isUnsaved,
  onStart,
  onAsked,
  onDecided,
  onStopped,
  onRefused,
  onNotStored,
  loadStored,
}: {
  live: LiveState;
  chat: Pick<
    UseChatHelpers<ChatMessage>,
    'messages' | 'setMessages' | 'sendMessage' | 'regenerate' | 'stop' | 'clearError'
  >;
  /** An answer is being written. */
  running: boolean;
  /** Why the last request failed, unless the view deals with it. */
  error: Error | undefined;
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
  /** A new message was turned down and is off the screen: say why, and give its text back. */
  onRefused(error: unknown, texts: SentText[]): void;
  /** The server does not have these texts, and they are off the screen. */
  onNotStored(texts: SentText[]): void;
  /** Shows what is stored; null when it could not be read. Shows nothing once `gaveUp`. */
  loadStored(gaveUp: AbortSignal): Promise<ChatMessage[] | null>;
}) {
  // The callbacks of a request are made before `useChat` gives its messages out.
  useEffect(() => live.connect(setMessages), [live, setMessages]);

  // A new message over an answer that waits got no word from the server: did it decline the
  // calls or not? Until that is known neither the boxes nor "declined" can be shown.
  const [unreadable, setUnreadable] = useState<Error | null>(null);
  const undecided =
    error !== undefined &&
    chatErrorStatus(error) !== 404 && // the whole conversation is gone
    messages.at(-1)?.role === 'user' &&
    anyWaits(messages);
  const recovering = undecided && unreadable !== error;
  const [reading, setReading] = useState(false);
  const settling = reading || recovering;
  const busy = running || settling;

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

  /** What was sent after the answer that waits. */
  function textsAfterBox(): SentText[] {
    const at = messages.findLastIndex((m) => m.role === 'assistant');
    return messages
      .slice(at + 1)
      .map((m) => ({ id: m.id, text: messageText(m), metadata: m.metadata }));
  }

  /**
   * Shows what is stored, and gives back those of `sent` that are not. Nothing can be asked
   * meanwhile: it would be lost when the stored messages come. False when they do not.
   */
  async function readAgain(sent: SentText[]): Promise<boolean> {
    setReading(true);
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), STORED_WITHIN_MS);
    try {
      const stored = await Promise.race([
        loadStored(limit.signal),
        new Promise<null>((resolve) =>
          limit.signal.addEventListener('abort', () => resolve(null), { once: true }),
        ),
      ]);
      if (stored === null) return false;
      const ids = new Set(stored.map((m) => m.id));
      const missing = sent.filter((m) => !ids.has(m.id));
      // An empty list: the conversation is gone, and shown as such.
      if (stored.length > 0 && missing.length > 0) onNotStored(missing);
      return true;
    } finally {
      clearTimeout(timer);
      setReading(false);
    }
  }

  const recover = useEffectEvent(async (failure: Error) => {
    const sent = textsAfterBox();
    const { request } = live;
    // Only a first try: an earlier one of the same message may have been stored.
    if (isRefusal(failure) && sent.length === 1 && request && 'added' in request) {
      onStopped(false);
      setMessages(messages.slice(0, -1));
      clearError();
      onRefused(failure, sent);
    } else if (await readAgain(sent)) {
      onStopped(false);
      clearError();
    } else {
      setUnreadable(failure);
    }
  });
  useEffect(() => {
    // Once per error: it is cleared, or found unreadable.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (recovering && error) void recover(error);
  }, [recovering, error]);

  async function stopAnswer() {
    if (settling) return; // nothing runs any more
    const last = messages.at(-1);
    if (last?.role === 'user' && anyWaits(messages)) {
      const sent = textsAfterBox();
      setReading(true);
      await stop();
      onStopped(!(await readAgain(sent)));
      return;
    }
    if (last && live.waitsForDecision) {
      live.keepSnapshot(null);
      onStopped(false);
      setReading(true);
      await stop();
      // It may have been taken all the same. Unless that can be read, say what is not known.
      if (!(await readAgain([]))) {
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

  return { approvals, busy, settling, readAgain, regenerateLast, retry, stopAnswer };
}
