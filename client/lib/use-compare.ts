'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isPickable, type CompareRequestBody } from '@ai-chatbot/shared';
import { API_URL, apiFetch } from './api';
import type { ChatErrorCode } from './chat-errors';
import { fetchWithRefresh, NotSentError, type ChatMessage } from './chat-transport';
import { readCompareStream } from './compare-stream';
import { messageText } from './message-text';
import { markRateLimited } from './rate-limited-models';
import { useMounted } from './use-mounted';

/** A question for two models. Asking it again sends the same id, so it is stored once. */
export interface CompareQuestion {
  message: ChatMessage;
  modelIds: [string, string];
}

type Answers = [ChatMessage, ChatMessage];

/** Why the question has no answer to pick; a null `code`: stopped, or each side shows its own. */
export interface CompareFailure {
  code: ChatErrorCode | null;
  stopped: boolean;
}

interface State {
  question: CompareQuestion;
  /** While they run an answer has no `status`; it gets one when it ends. */
  answers: Answers;
  /** Null while the answers are running. */
  failure: CompareFailure | null;
}

export interface CompareCallbacks {
  /** The server took the question: the conversation exists and the question is stored. */
  onAccepted(): void;
  /** Both have ended and at least one can be picked. They are stored messages from here on. */
  onReady(answers: Answers): void;
  /**
   * The server turned the request down, or it was never made (`NotSentError`). Resolves to
   * true when that is dealt with, else to what to show with a way to ask again.
   */
  onRefused(error: unknown): Promise<true | CompareFailure>;
}

const withMeta = (m: ChatMessage, metadata: ChatMessage['metadata']): ChatMessage => ({
  ...m,
  metadata: { ...m.metadata, ...metadata },
});

/** Whether an answer can be picked, as the server judges it. */
export const canPick = (m: ChatMessage) =>
  isPickable({ status: m.metadata?.status ?? 'stopped', text: messageText(m) });

/** Two empty answers, until the first event brings their ids. */
function blank({ message, modelIds }: CompareQuestion): Answers {
  const compare = { id: `asked-${message.id}`, picked: null };
  const side = (n: 0 | 1): ChatMessage => ({
    id: `${compare.id}-${n}`,
    role: 'assistant',
    parts: [],
    metadata: { modelId: modelIds[n], compare },
  });
  return [side(0), side(1)];
}

/**
 * One question, two answers. Both stay out of `useChat` while they run - it can only write
 * one answer - and are handed over as messages once they have ended (ADR-0010).
 */
export function useCompare({
  conversationId,
  projectId,
  ready,
  onPicked,
}: {
  conversationId: string;
  /** The project a new conversation is created in. */
  projectId?: string;
  /** As in `createChatTransport`: no request is made when it resolves false. */
  ready(): Promise<boolean>;
  onPicked(answer: ChatMessage): void;
}) {
  const [state, setState] = useState<State | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const mounted = useMounted();
  // Leaving the page stops both answers, as useChat does with one.
  useEffect(() => () => abort.current?.abort(), []);

  /**
   * Resolves once both have ended; to true when they were stopped from here. After the
   * page is gone no callback is called any more.
   */
  async function ask(
    question: CompareQuestion,
    isNew: boolean,
    on: CompareCallbacks,
  ): Promise<boolean> {
    const controller = new AbortController();
    abort.current = controller;
    let answers = blank(question);
    const show = (next: Answers) => {
      answers = next;
      setState({ question, answers, failure: null });
    };
    const change = (side: 0 | 1, to: (m: ChatMessage) => ChatMessage) =>
      show(side === 0 ? [to(answers[0]), answers[1]] : [answers[0], to(answers[1])]);
    const fail = (failure: CompareFailure) => setState({ question, answers, failure });
    show(answers);

    const { message, modelIds } = question;
    const skillId = message.metadata?.skillId;
    const body: CompareRequestBody = {
      conversationId,
      isNew,
      modelIds,
      message: {
        id: message.id,
        role: 'user',
        parts: [{ type: 'text', text: messageText(message) }],
      },
      ...(skillId ? { skillId } : {}),
      ...(isNew && projectId ? { projectId } : {}),
    };

    let done = false;
    let started = false;
    let refusal: unknown = null;
    try {
      if (!(await ready())) throw new NotSentError();
      controller.signal.throwIfAborted();
      const res = await fetchWithRefresh(`${API_URL}/chat/compare`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!mounted.current) return true;
      if (res.ok) {
        on.onAccepted();
        await readCompareStream(res, (e) => {
          if (e.type === 'start') {
            started = true;
            const compare = { id: e.compareId, picked: null };
            const named = (n: 0 | 1) => ({
              ...withMeta(answers[n], { modelId: e.sides[n].modelId, compare }),
              id: e.sides[n].messageId,
            });
            show([named(0), named(1)]);
          } else if (e.type === 'delta') {
            change(e.side, (m) => ({
              ...m,
              parts: [{ type: 'text', text: messageText(m) + e.text }],
            }));
          } else if (e.type === 'end') {
            const { status, errorCode } = e;
            if (errorCode === 'PROVIDER_RATE_LIMITED') markRateLimited(modelIds[e.side]);
            change(e.side, (m) => withMeta(m, { status, ...(errorCode ? { errorCode } : {}) }));
          } else {
            done = true;
          }
        });
      } else {
        // The same shape as an error of the useChat transport, so chatErrorCode reads it.
        refusal = Object.assign(new Error(await res.text()), { statusCode: res.status });
      }
    } catch (err) {
      // Anything else is lost or stopped: told apart below.
      if (err instanceof NotSentError && !controller.signal.aborted) refusal = err;
    }
    if (abort.current === controller) abort.current = null;
    if (!mounted.current) return true;

    if (refusal !== null) {
      const outcome = await on.onRefused(refusal);
      if (outcome === true) setState(null);
      else fail(outcome);
      return false;
    }
    // What was still running ended with the connection; the server keeps it as stopped too.
    const cut = (m: ChatMessage) => (m.metadata?.status ? m : withMeta(m, { status: 'stopped' }));
    answers = [cut(answers[0]), cut(answers[1])];
    const stopped = !done && controller.signal.aborted;
    if ((done || (stopped && started)) && answers.some(canPick)) {
      on.onReady(answers);
      setState(null);
    } else {
      fail({ code: done || stopped ? null : 'NETWORK', stopped });
    }
    return stopped;
  }

  /** Ends both answers; the server keeps what each had. */
  const stop = useCallback(() => abort.current?.abort(), []);
  const clear = useCallback(() => setState(null), []);

  /** Rejects with the `ApiError` when the pick did not go through. */
  async function pick(answer: ChatMessage): Promise<void> {
    const compareId = answer.metadata?.compare?.id;
    if (picking !== null || !compareId) return;
    setPicking(answer.id);
    try {
      await apiFetch(
        `/conversations/${encodeURIComponent(conversationId)}/compare/${encodeURIComponent(compareId)}/pick`,
        { method: 'POST', body: JSON.stringify({ messageId: answer.id }) },
      );
      if (mounted.current) onPicked(answer);
    } finally {
      setPicking(null);
    }
  }

  return {
    /** The question being compared, or the last one that got no answer. */
    question: state?.question ?? null,
    answers: state?.answers ?? null,
    compareId: state?.answers[0].metadata?.compare?.id ?? null,
    failure: state?.failure ?? null,
    picking,
    ask,
    stop,
    clear,
    pick,
  };
}
