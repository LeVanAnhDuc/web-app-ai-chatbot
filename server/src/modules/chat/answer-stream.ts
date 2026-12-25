import type { Logger } from '@nestjs/common';
import { asSchema, isStepCount, streamText } from 'ai';
import type {
  LanguageModelUsage,
  ModelMessage,
  TextStreamPart,
  ToolSet,
} from 'ai';
import type { Response } from 'express';
import { partsText } from '@ai-chatbot/shared';
import type { ErrorCode } from '@ai-chatbot/shared';
import {
  mapProviderError,
  PROVIDER_TIMEOUT_REASON,
} from '../ai/provider-errors.js';
import type { StoredAssistant } from '../conversations/conversations.service.js';
import { estimateTokens } from '../usage/estimate.js';
import type { CallUsage } from '../usage/usage.service.js';
import {
  recordTool,
  settleTools,
  toStreamPart,
  valueText,
} from './answer-parts.js';
import type { AnswerPart } from './answer-parts.js';
import { fitResults, resultText } from './context.js';

export interface ChatTimeouts {
  /**
   * No text and no tool call this long after a model call started ->
   * PROVIDER_TIMEOUT (NFR-REL-01).
   */
  firstTextMs: number;
  /** The whole answer may not take longer than this -> PROVIDER_TIMEOUT. */
  totalMs: number;
  /** The same for an answer that may use tools. */
  totalWithToolsMs: number;
}

export const DEFAULT_TIMEOUTS: ChatTimeouts = {
  firstTextMs: 30_000,
  totalMs: 120_000,
  totalWithToolsMs: 240_000,
};

/** Steps that may use tools; the call after them has to conclude. */
const TOOL_STEPS = 8;
/** Calls of one answer that reach an app; one step can ask for any number. */
const TOOL_CALLS = 16;

/** Abort reason of a client hang-up: a stop, never an error. */
export const CLIENT_STOP = 'stopped';
const ABORTED = Symbol('aborted');

export type Part = TextStreamPart<ToolSet>;

/** One answer of one model: a single call, or several when it has tools. */
export interface ModelCall {
  modelId: string;
  model: Parameters<typeof streamText>[0]['model'];
  messages: ModelMessage[];
  /** The system prompt; undefined sends none. */
  instructions: string | undefined;
  /**
   * Only `dynamicTool`s; undefined runs one plain call. What `execute` throws is
   * told to the model and shown to the user as it is: throw nothing but safe text.
   */
  tools?: ToolSet;
}

/** How an answer ended, ready to be stored. */
export type AnswerEnd = Pick<
  StoredAssistant,
  'text' | 'status' | 'errorCode'
> & { parts: AnswerPart[] };

/** The client already hung up: 'close' has fired and will not fire again. */
export function hungUp(res: Response): boolean {
  return res.destroyed || res.writableEnded;
}

/** One request to the provider. */
interface Step {
  messages: ModelMessage[];
  /** The text and tool arguments that came back. */
  output: string;
  /** What the provider reported, if it got that far. */
  usage?: Pick<LanguageModelUsage, 'inputTokens' | 'outputTokens'>;
}

/** jsonb rejects U+0000 and lone surrogates: without this the answer is lost. */
const storableText = (text: string) =>
  text.replaceAll('\u0000', '').toWellFormed();

/** Everything of the messages that a model reads. */
function inputText(messages: ModelMessage[]): string {
  return messages
    .map(({ content }) =>
      typeof content === 'string'
        ? content
        : content
            .map((p) => {
              if (p.type === 'text') return p.text;
              if (p.type === 'tool-call') return valueText(p.input);
              return p.type === 'tool-result' ? resultText(p) : '';
            })
            .join(''),
    )
    .join('');
}

/** The tool definitions as every model call carries them. */
function toolsText(tools: ToolSet = {}): string {
  return Object.entries(tools)
    .map(
      ([name, { description, inputSchema }]) =>
        name +
        (typeof description === 'string' ? description : '') +
        JSON.stringify(asSchema(inputSchema).jsonSchema),
    )
    .join('');
}

/** The tools of one answer: together they run at most TOOL_CALLS times. */
function limitCalls(tools: ToolSet): ToolSet {
  let calls = 0;
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => {
      const { execute } = tool;
      if (!execute) return [name, tool];
      const limited: typeof execute = (input, options) => {
        // Counted before anything is awaited: the calls of a step run together.
        if (++calls > TOOL_CALLS) {
          // Without a name the model and the user get the message alone.
          throw Object.assign(
            new Error(
              `The limit of ${TOOL_CALLS} tool calls in one answer was reached. ` +
                'Answer with what you have.',
            ),
            { name: '' },
          );
        }
        return execute(input, options);
      };
      return [name, { ...tool, execute: limited }];
    }),
  ) as ToolSet;
}

/**
 * What an answer counts for (design usage §3): of each step the provider's own
 * numbers when it gave any, else an estimate - except that a failure without
 * output costs the user nothing, and a first call refused with 429 did not even
 * use up a request.
 */
function usageOf(
  { instructions = '', tools }: Pick<ModelCall, 'instructions' | 'tools'>,
  steps: Step[],
  end: Pick<AnswerEnd, 'status' | 'errorCode'>,
): CallUsage {
  const reported = (n: number | undefined) =>
    n !== undefined && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
  const sum = { inputTokens: 0, outputTokens: 0, charged: false };
  for (const step of steps) {
    const input = reported(step.usage?.inputTokens);
    const output = reported(step.usage?.outputTokens);
    const text = storableText(step.output);
    const failed = end.status === 'error' && step === steps.at(-1);
    if (failed && !text && input === undefined && output === undefined) {
      continue;
    }
    sum.inputTokens +=
      input ??
      estimateTokens(
        instructions + toolsText(tools) + inputText(step.messages),
      );
    sum.outputTokens += output ?? estimateTokens(text);
    sum.charged = true;
  }
  const refused = !sum.charged && end.errorCode === 'PROVIDER_RATE_LIMITED';
  return { ...sum, requests: refused ? 0 : steps.length };
}

/**
 * Runs one answer to its end and never throws: a failure, a timeout and a stop
 * (`abort` with CLIENT_STOP) are all ways to end. A failed tool is not: the model
 * is told and goes on. Every part goes to `emit`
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
      parts: [],
      text: '',
      status: 'stopped',
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        charged: false,
        requests: 0,
      },
    };
  }

  const tools = call.tools && limitCalls(call.tools);
  // A plain call is its only step; with tools each one is added as it starts.
  const steps: Step[] = tools ? [] : [{ messages: call.messages, output: '' }];

  const timeoutAbort = () => abort.abort(PROVIDER_TIMEOUT_REASON);
  let firstTextTimer: NodeJS.Timeout | undefined;
  const awaitFirstText = () => {
    clearTimeout(firstTextTimer);
    firstTextTimer = setTimeout(timeoutAbort, opts.timeouts.firstTextMs);
  };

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
    ...(tools && {
      tools,
      stopWhen: [
        isStepCount(TOOL_STEPS + 1),
        // Else a call that failed after a broken tool call would be followed up.
        ({ steps: done }) => done.at(-1)?.finishReason === 'error',
      ],
      prepareStep: ({ stepNumber, messages, initialMessages }) => {
        // The user left while the last tool ran: no call nobody waits for.
        signal.throwIfAborted();
        const sent = fitResults(messages, initialMessages.length);
        steps.push({ messages: sent, output: '' });
        awaitFirstText();
        return {
          messages: sent,
          // The tools stay listed: some providers refuse a history of tool calls
          // without them.
          ...(stepNumber >= TOOL_STEPS ? { toolChoice: 'none' as const } : {}),
        };
      },
      // Known before the tools run, so a stop during one counts the real numbers.
      onLanguageModelCallEnd: ({ usage }) => {
        steps.at(-1)!.usage = usage;
      },
    }),
  });

  awaitFirstText();
  const totalTimer = setTimeout(
    timeoutAbort,
    tools ? opts.timeouts.totalWithToolsMs : opts.timeouts.totalMs,
  );

  const aborted = new Promise<typeof ABORTED>((resolve) => {
    signal.addEventListener('abort', () => resolve(ABORTED), { once: true });
  });

  const parts: AnswerPart[] = [];
  /** The step being read; the SDK may already be at the next one. */
  let reading = 0;
  const received = (output: string) => {
    const step = steps[reading];
    if (step) step.output += output;
    if (reading === steps.length - 1) clearTimeout(firstTextTimer);
  };
  /** Calls whose arguments were counted as they were written. */
  const written = new Set<string>();
  let failure: { error: unknown } | undefined;
  let finish: Part | undefined;
  const reader = result.stream.getReader();
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), aborted]);
      if (next === ABORTED || next.done) break;
      const part = next.value;
      switch (part.type) {
        case 'start-step':
          parts.push({ type: 'step-start' });
          emit(part);
          break;
        case 'text-delta':
          if (part.text.length > 0) {
            received(part.text);
            const open = parts.at(-1);
            if (open?.type === 'text') open.text += part.text;
            else parts.push({ type: 'text', text: part.text });
          }
          emit(part);
          break;
        // The browser hears of a tool once its arguments are complete.
        case 'tool-input-start':
          if (tools) received('');
          break;
        case 'tool-input-delta':
          if (tools && part.delta) {
            written.add(part.id);
            received(part.delta);
          }
          break;
        case 'tool-input-end':
          break;
        case 'tool-call':
        case 'tool-result':
        case 'tool-error': {
          // Without tools a call is the model's invention, not activity.
          if (!tools) break;
          if (part.type === 'tool-call') {
            // Forgotten here: a later step may use the id again.
            const counted = written.delete(part.toolCallId);
            received(counted ? '' : valueText(part.input));
          }
          if (part.type === 'tool-result' && part.preliminary) break;
          const tool = recordTool(parts, part);
          if (tool) emit(toStreamPart(tool));
          break;
        }
        case 'finish-step': {
          const step = steps[reading++];
          if (step) step.usage = part.usage;
          emit(part);
          break;
        }
        case 'error':
          failure = { error: part.error };
          break;
        case 'finish':
          finish = part;
          break;
        case 'abort':
          break;
        default:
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

  for (const tool of settleTools(parts, signal.aborted)) {
    emit(toStreamPart(tool));
  }
  for (const part of parts) {
    if (part.type === 'text') part.text = storableText(part.text);
  }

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
    parts,
    text: partsText(parts),
    status,
    ...(errorCode ? { errorCode } : {}),
  };
  return {
    ...end,
    usage: usageOf(call, steps, end),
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
