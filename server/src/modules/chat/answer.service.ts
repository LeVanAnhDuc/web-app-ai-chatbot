import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { pipeUIMessageStreamToResponse, toUIMessageStream } from 'ai';
import type { ModelMessage } from 'ai';
import type { Response } from 'express';
import { canContinue, partsText } from '@ai-chatbot/shared';
import type { ErrorCode } from '@ai-chatbot/shared';
import { PROVIDER_TIMEOUT_REASON } from '../ai/provider-errors.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type { StoredAssistant } from '../conversations/conversations.service.js';
import { UsageService } from '../usage/usage.service.js';
import type { UsageEntry } from '../usage/usage.service.js';
import { FailedModels } from './failed-models.js';
import type { AnswerPart } from './answer-parts.js';
import {
  imagesIn,
  answerErrorCode,
  CLIENT_STOP,
  DEFAULT_TIMEOUTS,
  hungUp,
  logStoreFailure,
  runAnswer,
} from './answer-stream.js';
import type { AnswerEnd, ModelCall, Part } from './answer-stream.js';

/** A turn whose question is stored and whose conversation is locked. */
export interface OpenTurn extends Pick<
  ModelCall,
  'messages' | 'instructions' | 'tools' | 'resume'
> {
  conversationId: string;
  /** The stored answer that goes on in its place; without it a new one is made. */
  answerId?: string;
  /** Regenerate only: the assistant message this answer may replace. */
  replaceId?: string;
  regenerate: boolean;
  release: () => void;
}

/** A model that may answer in place of the one the user chose (FR-34). */
export interface StandIn extends Pick<
  ModelCall,
  'modelId' | 'model' | 'chatOnly'
> {
  /** What it is given: its room may differ. Rejects when the conversation is gone. */
  messages: () => Promise<ModelMessage[]>;
}

/** What `prepare` works with. */
export interface OpenAnswer {
  abort: AbortController;
  emit: (part: Part) => void;
  /** Stores the parts so far as an answer that was cut off. */
  store: (parts: AnswerPart[]) => Promise<void>;
}

export interface Turn
  extends
    OpenTurn,
    ModelCall,
    Pick<UsageEntry, 'userId' | 'startedAt' | 'turns'> {
  /**
   * Runs before the model is called, on the time of the answer, and gives the parts
   * to go on from. It must not throw: the stream has begun.
   */
  prepare?: (answer: OpenAnswer) => Promise<AnswerPart[]>;
  /** Tried in order while nothing was written; not together with `resume`. */
  standIns?: StandIn[];
}

const PROVIDER_FAILURES: ReadonlySet<ErrorCode> = new Set([
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_TIMEOUT',
  'PROVIDER_UNAVAILABLE',
]);

/** Streams one answer to the browser, stores it and counts it. */
@Injectable()
export class AnswerService {
  private readonly logger = new Logger('AnswerService');
  timeouts = DEFAULT_TIMEOUTS;

  constructor(
    private readonly conversations: ConversationsService,
    private readonly usage: UsageService,
    private readonly failed: FailedModels,
  ) {}

  /**
   * Streams the answer to `res`, persists the outcome and counts it before the
   * client is told how it ended, so one that reacts to that (reload, next
   * message, try again) always sees the stored state and a free lock.
   */
  async send(res: Response, turn: Turn): Promise<void> {
    // One for each model that is tried: a timeout ends only its own.
    let abort = new AbortController();
    const id = turn.answerId ?? randomUUID();
    let finished = false;
    let clientGone = false;

    // The client may have hung up while we were saving / loading: treat it as a
    // stop right here. No await until the listener is there, so none slips through.
    if (hungUp(res)) abort.abort(CLIENT_STOP);
    const onClose = () => {
      if (!finished) abort.abort(CLIENT_STOP);
    };
    res.on('close', onClose);

    let out!: ReadableStreamDefaultController<Part>;
    const parts = new ReadableStream<Part>({
      start(controller) {
        out = controller;
      },
      cancel() {
        clientGone = true;
        if (!finished) abort.abort(CLIENT_STOP);
      },
    });
    let started = false;
    const emit = (part: Part) => {
      if (part.type === 'start') {
        // `prepare` began the message; the model call would begin it again.
        if (started) return;
        started = true;
      }
      if (clientGone) return;
      try {
        out.enqueue(part);
      } catch {
        clientGone = true;
      }
    };

    pipeUIMessageStreamToResponse({
      response: res,
      stream: toUIMessageStream({
        stream: parts,
        // Reasoning is neither shown nor stored (spec 5.3).
        sendReasoning: false,
        generateMessageId: () => id,
        messageMetadata: ({ part }) =>
          part.type === 'start'
            ? { modelId: turn.modelId }
            : part.type === 'raw'
              ? part.rawValue
              : undefined,
        // Only the code leaves the server: no provider text, no key.
        onError: (error) => answerErrorCode(error),
        // Those of a tool are the text the model was given, as it is stored.
        redactToolErrors: false,
      }),
    }).catch(() => undefined);

    /** Who answers; the browser hears of a change through `raw`, which no provider sends. */
    let by: Pick<StoredAssistant, 'modelId' | 'fallback'> = {
      modelId: turn.modelId,
    };
    const change = (to: typeof by) => {
      by = to;
      emit({ type: 'raw', rawValue: { ...by, fallback: by.fallback ?? null } });
    };

    /** The answer has a row, and what it replaces is gone. */
    let stored = turn.answerId !== undefined;
    const store = async (end: AnswerEnd): Promise<void> => {
      await this.conversations.putAssistant(
        turn.conversationId,
        { id, ...by, ...end },
        stored ? undefined : turn.replaceId,
      );
      stored = true;
    };
    const storeCutOff = (soFar: AnswerPart[]) =>
      store({ parts: soFar, text: partsText(soFar), status: 'stopped' });

    let { resume } = turn;
    let budget: NodeJS.Timeout | undefined;
    if (turn.prepare) {
      budget = setTimeout(
        () => abort.abort(PROVIDER_TIMEOUT_REASON),
        this.timeouts.totalWithToolsMs,
      );
      emit({ type: 'start' });
      resume = await turn.prepare({ abort, emit, store: storeCutOff });
    }
    const standIns = turn.standIns ?? [];
    /** Counts the newest try; the one that ends the answer only once that is stored. */
    let count = async () => {};
    const run = async (call: ModelCall, tried: number) => {
      const { usage, ...result } = await runAnswer(call, {
        abort,
        timeouts:
          tried < standIns.length
            ? {
                ...this.timeouts,
                firstTextMs: this.timeouts.firstTextWithStandInMs,
              }
            : this.timeouts,
        emit,
        logger: this.logger,
        beforeWrite: storeCutOff,
      });
      count = () =>
        this.usage.record({ ...turn, modelId: call.modelId, usage });
      // An image may be why, and says nothing about the model for everybody else.
      if (failedToAnswer(result) && imagesIn(call.messages) === 0) {
        this.failed.note(call.modelId);
      }
      return result;
    };

    let result = await run({ ...turn, resume }, 0);
    const first = result;
    for (const [i, standIn] of standIns.entries()) {
      if (!failedToAnswer(result) || clientGone || hungUp(res)) break;
      const messages = await standIn.messages().catch(() => undefined);
      if (!messages) break;
      await count();
      abort = new AbortController();
      if (hungUp(res)) abort.abort(CLIENT_STOP);
      change({
        modelId: standIn.modelId,
        fallback: { from: turn.modelId, code: first.errorCode! },
      });
      result = await run({ ...turn, ...standIn, messages }, i + 1);
    }
    if (by.fallback && failedToAnswer(result)) {
      // None could: the user is told about the model they chose.
      result = first;
      change({ modelId: turn.modelId });
    }
    const { last, ...end } = result;
    clearTimeout(budget);

    if (!addsNothing(turn, end) && (stored || isWorthKeeping(turn, end))) {
      try {
        await store(end);
      } catch (err) {
        // The client already has its answer.
        logStoreFailure(this.logger, turn.conversationId, err);
      }
    }
    await count();

    finished = true;
    res.off('close', onClose);
    turn.release();
    if (last) emit(last);
    try {
      out.close();
    } catch {
      // the client hung up and the stream is already cancelled
    }
  }
}

/** The provider failed before anything was written or done: another model may try. */
function failedToAnswer(end: AnswerEnd): boolean {
  return (
    end.status === 'error' &&
    end.errorCode !== undefined &&
    PROVIDER_FAILURES.has(end.errorCode) &&
    end.parts.every(
      (p) =>
        p.type === 'step-start' || (p.type === 'text' && p.text.trim() === ''),
    )
  );
}

/**
 * "Thử lại" that failed or was stopped before anything new came: the row stays as it
 * was, with the text that would have been written again.
 */
function addsNothing({ resume }: OpenTurn, end: AnswerEnd): boolean {
  return (
    resume !== undefined &&
    (end.status === 'error' || end.status === 'stopped') &&
    end.parts
      .slice(resume.length)
      .every((p) =>
        p.type === 'text' ? p.text.trim() === '' : p.type === 'step-start',
      )
  );
}

/**
 * Whether an answer without a row gets one. Regenerate only swaps the old answer for
 * one that is worth it (complete, waiting, or stopped with text); a failed or empty
 * retry leaves the old row alone (spec 5.3, FR-06). An answer that wrote has a row.
 */
function isWorthKeeping(
  { regenerate, replaceId }: OpenTurn,
  end: AnswerEnd,
): boolean {
  if (!regenerate) return true;
  // Nothing to lose; one with finished steps can be gone on with.
  if (!replaceId) return end.status !== 'error' || canContinue(end);
  return (
    end.status === 'complete' ||
    end.status === 'waiting' ||
    (end.status === 'stopped' && end.text.length > 0)
  );
}
