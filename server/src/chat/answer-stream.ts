import type { Logger } from '@nestjs/common';
import { streamText } from 'ai';
import type { ModelMessage, TextStreamPart, ToolSet } from 'ai';
import type { Response } from 'express';
import type { ErrorCode } from '@ai-chatbot/shared';
import {
  mapProviderError,
  PROVIDER_TIMEOUT_REASON,
} from '../ai/provider-errors.js';
import type { StoredAssistant } from '../conversations/conversations.service.js';
import { estimateTokens } from '../usage/estimate.js';
import type { CallUsage } from '../usage/usage.service.js';

export interface ChatTimeouts {
  /** No text this long after the call started -> PROVIDER_TIMEOUT (NFR-REL-01). */
  firstTextMs: number;
  /** The whole answer may not take longer than this -> PROVIDER_TIMEOUT. */
  totalMs: number;
}

export const DEFAULT_TIMEOUTS: ChatTimeouts = {
  firstTextMs: 30_000,
  totalMs: 120_000,
};

/** Abort reason of a client hang-up: a stop, never an error. */
export const CLIENT_STOP = 'stopped';
const ABORTED = Symbol('aborted');

export type Part = TextStreamPart<ToolSet>;

/** One call of one model. */
export interface ModelCall {
  modelId: string;
  model: Parameters<typeof streamText>[0]['model'];
  messages: ModelMessage[];
  /** The system prompt; undefined sends none. */
  instructions: string | undefined;
}

/** How an answer ended, ready to be stored. */
export type AnswerEnd = Pick<StoredAssistant, 'text' | 'status' | 'errorCode'>;

/** The client already hung up: 'close' has fired and will not fire again. */
export function hungUp(res: Response): boolean {
  return res.destroyed || res.writableEnded;
}

type FinishPart = Extract<Part, { type: 'finish' }>;

/** The text a call sends to the model: the system prompt and every message. */
function inputText({ instructions = '', messages }: ModelCall): string {
  const texts = messages.map(({ content }) =>
    typeof content === 'string'
      ? content
      : content.map((p) => (p.type === 'text' ? p.text : '')).join(''),
  );
  return instructions + texts.join('');
}

/**
 * What a call counts for (design usage §3): the provider's own numbers when it
 * gave any, else an estimate - except that a failure without text costs the user
 * nothing, and a 429 without text did not even use up a request.
 */
function usageOf(
  call: ModelCall,
  end: AnswerEnd,
  finish: FinishPart | undefined,
): CallUsage {
  const reported = (n: number | undefined) =>
    n !== undefined && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
  const input = reported(finish?.totalUsage.inputTokens);
  const output = reported(finish?.totalUsage.outputTokens);
  if (
    end.status === 'error' &&
    end.text === '' &&
    input === undefined &&
    output === undefined
  ) {
    return {
      inputTokens: 0,
      outputTokens: 0,
      charged: false,
      requested: end.errorCode !== 'PROVIDER_RATE_LIMITED',
    };
  }
  return {
    inputTokens: input ?? estimateTokens(inputText(call)),
    outputTokens: output ?? estimateTokens(end.text),
    charged: true,
    requested: true,
  };
}

/**
 * Runs one model call to its end and never throws: a failure, a timeout and a
 * stop (`abort` with CLIENT_STOP) are all ways to end. Every part goes to `emit`
 * as it arrives, except the one that tells the client how it ended: `last`, a
 * `finish` or an `error`, is handed back, for a caller that sends it only once the
 * answer is stored and counted (invariant 23). A stop has none.
 */
export async function runAnswer(
  call: ModelCall,
  opts: {
    abort: AbortController;
    timeouts: ChatTimeouts;
    emit: (part: Part) => void;
    logger: Logger;
  },
): Promise<AnswerEnd & { usage: CallUsage; last?: Part }> {
  const { abort, emit } = opts;
  const { signal } = abort;

  // The client left before the call: streamText would still make it, and the
  // user would pay for an answer nobody asked for any more.
  if (signal.aborted) {
    return {
      text: '',
      status: 'stopped',
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        charged: false,
        requested: false,
      },
    };
  }

  const result = streamText({
    model: call.model,
    messages: call.messages,
    instructions: call.instructions,
    abortSignal: signal,
    // A free tier that says 429 will say it again: tell the user right away
    // instead of retrying behind their back (they have "Thử lại").
    maxRetries: 0,
    // The default handler prints the raw provider error (NFR-SEC-02).
    onError: () => undefined,
  });

  const timeoutAbort = () => abort.abort(PROVIDER_TIMEOUT_REASON);
  const firstTextTimer = setTimeout(timeoutAbort, opts.timeouts.firstTextMs);
  const totalTimer = setTimeout(timeoutAbort, opts.timeouts.totalMs);

  const aborted = new Promise<typeof ABORTED>((resolve) => {
    signal.addEventListener('abort', () => resolve(ABORTED), { once: true });
  });

  let text = '';
  let failure: { error: unknown } | undefined;
  let finish: FinishPart | undefined;
  const reader = result.stream.getReader();
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), aborted]);
      if (next === ABORTED || next.done) break;
      const part = next.value;
      if (part.type === 'text-delta') {
        if (part.text.length > 0) {
          text += part.text;
          clearTimeout(firstTextTimer);
        }
        emit(part);
      } else if (part.type === 'error') {
        failure = { error: part.error };
      } else if (part.type === 'finish') {
        finish = part;
      } else if (part.type !== 'abort') {
        emit(part);
      }
    }
  } catch (error) {
    failure = { error };
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  clearTimeout(firstTextTimer);
  clearTimeout(totalTimer);

  let status: StoredAssistant['status'];
  let errorCode: ErrorCode | undefined;
  let last: Part | undefined;
  if (signal.aborted && signal.reason === PROVIDER_TIMEOUT_REASON) {
    status = 'error';
    errorCode = 'PROVIDER_TIMEOUT';
    last = { type: 'error', error: PROVIDER_TIMEOUT_REASON };
  } else if (signal.aborted) {
    status = 'stopped';
  } else if (failure) {
    status = 'error';
    errorCode = mapProviderError(failure.error);
    last = { type: 'error', error: failure.error };
  } else {
    status = 'complete';
    last = finish;
  }
  if (errorCode) {
    const raw = (failure?.error as { statusCode?: unknown } | undefined)
      ?.statusCode;
    opts.logger.warn(
      `model=${call.modelId} code=${errorCode}${typeof raw === 'number' ? ` status=${raw}` : ''}`,
    );
  }

  const end: AnswerEnd = {
    // jsonb rejects U+0000 and lone surrogates: without this the answer is lost.
    text: text.replaceAll('\u0000', '').toWellFormed(),
    status,
    ...(errorCode ? { errorCode } : {}),
  };
  return {
    ...end,
    usage: usageOf(call, end, finish),
    ...(last ? { last } : {}),
  };
}

/** Says why an answer was not stored, without a word of it (NFR-SEC-02). */
export function logStoreFailure(
  logger: Logger,
  conversationId: string,
  err: unknown,
): void {
  const code = (err as { code?: unknown } | null)?.code;
  // P2003 / P2025: the conversation was deleted while streaming - expected.
  if (code === 'P2003' || code === 'P2025') {
    logger.log(
      `conversation ${conversationId} was deleted during the stream; answer not stored`,
    );
  } else {
    logger.error(
      `could not store the answer (${typeof code === 'string' ? code : 'unknown'})`,
    );
  }
}
