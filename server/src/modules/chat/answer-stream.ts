import type { Logger } from '@nestjs/common';
import { asSchema, convertToModelMessages, isStepCount, streamText } from 'ai';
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
import { storableText, toStreamPart, valueText } from './answer-parts.js';
import type { AnswerPart } from './answer-parts.js';
import { fitResults, resultText, withoutToolCalls } from './context.js';
import { AnswerFailure, STORE_FAILED, ToolCalls } from './tool-calls.js';

export interface ChatTimeouts {
  /**
   * No text and no tool call this long after a model call started ->
   * PROVIDER_TIMEOUT (NFR-REL-01).
   */
  firstTextMs: number;
  /** The same while another model could still answer instead (FR-34). */
  firstTextWithStandInMs: number;
  /** The whole answer may not take longer than this -> PROVIDER_TIMEOUT. */
  totalMs: number;
  /** The same for an answer that may use tools. */
  totalWithToolsMs: number;
}

export const DEFAULT_TIMEOUTS: ChatTimeouts = {
  firstTextMs: 30_000,
  firstTextWithStandInMs: 20_000,
  totalMs: 120_000,
  totalWithToolsMs: 240_000,
};

/** Steps that may use tools; the call after them has to conclude. */
const TOOL_STEPS = 8;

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
   * One without `execute` makes the answer wait for the user.
   */
  tools?: ToolSet;
  /** The model cannot use tools, so it is not shown earlier calls either. */
  chatOnly?: boolean;
  /** Go on after these parts; `messages` does not contain them. */
  resume?: AnswerPart[];
}

/** How an answer ended, ready to be stored. */
export type AnswerEnd = Pick<
  StoredAssistant,
  'text' | 'status' | 'errorCode'
> & { parts: AnswerPart[] };

/** The code of what ended an answer: nothing else of it may leave the server. */
export function answerErrorCode(error: unknown): ErrorCode {
  return error instanceof AnswerFailure ? 'INTERNAL' : mapProviderError(error);
}

/** The client already hung up: 'close' has fired and will not fire again. */
export function hungUp(res: Response): boolean {
  return res.destroyed || res.writableEnded;
}

/** What an abort says went wrong; undefined for a stop. */
function abortFailure(signal: AbortSignal): { error: unknown } | undefined {
  const { reason } = signal as { reason: unknown };
  return reason === PROVIDER_TIMEOUT_REASON || reason === STORE_FAILED
    ? { error: reason }
    : undefined;
}

/** One request to the provider. */
interface Step {
  messages: ModelMessage[];
  /** The text and tool arguments that came back. */
  output: string;
  /** What the provider reported, if it got that far. */
  usage?: Pick<LanguageModelUsage, 'inputTokens' | 'outputTokens'>;
}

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

/** About what a picture of the largest side costs; providers count differently. */
const IMAGE_TOKENS = 1_100;

/** Files in messages for a model are images: any other file is text by then. */
export function imagesIn(messages: ModelMessage[]): number {
  let count = 0;
  for (const { role, content } of messages) {
    if (role !== 'user' || typeof content === 'string') continue;
    count += content.filter((part) => part.type === 'file').length;
  }
  return count;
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
      ) +
        imagesIn(step.messages) * IMAGE_TOKENS;
    sum.outputTokens += output ?? estimateTokens(text);
    sum.charged = true;
  }
  const refused = !sum.charged && end.errorCode === 'PROVIDER_RATE_LIMITED';
  return { ...sum, requests: refused ? 0 : steps.length };
}

/**
 * Runs one answer to its end and never throws: a failure, a timeout and a stop
 * (`abort` with CLIENT_STOP) are all ways to end. A failed tool is not: the model
 * is told and goes on. It ends as `waiting` when a call needs the user's approval.
 * The parts handed back begin with the resumed ones; everything else, `emit` and the
 * usage too, is about what is new. Every new part goes to `emit` as it arrives,
 * except the one that tells the client how it ended: `last`, a `finish` or an
 * `error`, is handed back, for a caller that sends it only once the answer is stored
 * and counted (invariant 23). A stop has none.
 */
export async function runAnswer(
  call: ModelCall,
  opts: {
    abort: AbortController;
    timeouts: ChatTimeouts;
    emit: (part: Part) => void;
    logger: Logger;
    /**
     * Awaited before a tool that is not `read` runs, with all parts so far and that
     * call as `unknown`: what is left if the process dies. When it rejects, the tool
     * does not run and the answer fails.
     */
    beforeWrite?: (parts: AnswerPart[]) => Promise<void>;
  },
): Promise<AnswerEnd & { usage: CallUsage; last?: Part }> {
  const { abort, emit } = opts;
  const { signal } = abort;
  const { resume = [] } = call;
  const parts: AnswerPart[] = resume.map((part) => ({ ...part }));

  const from = call.messages.length;
  let messages = call.messages;
  /** Why no model can be called at all. */
  let unusable: AnswerFailure | undefined;
  if (resume.length > 0) {
    try {
      // Provider data of the calls included, as it came. Each provider reads only
      // its own; Gemini 3 wants a signature on every call, and its package fills
      // in the documented placeholder for calls that another model made.
      messages = [
        ...messages,
        ...(await convertToModelMessages([
          { role: 'assistant', parts: resume },
        ])),
      ];
    } catch {
      unusable = new AnswerFailure('the parts to go on from cannot be read');
    }
  }

  if (call.chatOnly) messages = withoutToolCalls(messages);

  // The client left before the call: streamText would still make it, and the
  // user would pay for an answer nobody asked for any more.
  if (signal.aborted || unusable) {
    const failed = signal.aborted ? abortFailure(signal) : { error: unusable };
    const errorCode = failed && answerErrorCode(failed.error);
    if (errorCode) {
      opts.logger.warn(`model=${call.modelId} code=${errorCode}`);
    }
    return {
      parts,
      text: partsText(parts),
      ...(failed
        ? {
            status: 'error',
            errorCode,
            last: { type: 'error', error: failed.error },
          }
        : { status: 'stopped' }),
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        charged: false,
        requests: 0,
      },
    };
  }

  const stepsBefore = resume.filter((p) => p.type === 'step-start').length;

  const aborted = new Promise<typeof ABORTED>((resolve) => {
    if (signal.aborted) resolve(ABORTED);
    signal.addEventListener('abort', () => resolve(ABORTED), { once: true });
  });
  const toolCalls =
    call.tools &&
    new ToolCalls(call.tools, parts, {
      abort,
      aborted,
      beforeWrite: opts.beforeWrite,
    });
  const tools = toolCalls?.tools;
  // A plain call is its only step; with tools each one is added as it starts.
  const plain = resume.length > 0 ? fitResults(messages, from) : messages;
  const steps: Step[] = tools ? [] : [{ messages: plain, output: '' }];

  const timeoutAbort = () => abort.abort(PROVIDER_TIMEOUT_REASON);
  let firstTextTimer: NodeJS.Timeout | undefined;
  const awaitFirstText = () => {
    clearTimeout(firstTextTimer);
    firstTextTimer = setTimeout(timeoutAbort, opts.timeouts.firstTextMs);
  };

  const result = streamText({
    model: call.model,
    messages: tools ? messages : plain,
    instructions: call.instructions,
    abortSignal: signal,
    // A free tier that says 429 will say it again: tell the user right away
    // instead of retrying behind their back (they have "Thử lại").
    maxRetries: 0,
    // The default handler prints the raw provider error (NFR-SEC-02).
    onError: () => undefined,
    ...(toolCalls && {
      tools,
      stopWhen: [
        isStepCount(Math.max(TOOL_STEPS - stepsBefore, 0) + 1),
        // Else a call that failed after a broken tool call would be followed up.
        ({ steps: done }) => done.at(-1)?.finishReason === 'error',
      ],
      prepareStep: ({ stepNumber, messages: all }) => {
        // The user left while the last tool ran: no call nobody waits for.
        signal.throwIfAborted();
        const sent = fitResults(all, from);
        const conclude =
          toolCalls.nextStep() || stepsBefore + stepNumber >= TOOL_STEPS;
        steps.push({ messages: sent, output: '' });
        awaitFirstText();
        return {
          messages: sent,
          // The tools stay listed: some providers refuse a history of tool calls
          // without them.
          ...(conclude ? { toolChoice: 'none' as const } : {}),
        };
      },
      // Known before the tools run, so a stop during one counts the real numbers.
      onLanguageModelCallEnd: ({ usage, content }) => {
        steps.at(-1)!.usage = usage;
        toolCalls.callsMade(
          content.filter((p) => p.type === 'tool-call').length,
        );
      },
    }),
  });

  awaitFirstText();
  const totalTimer = setTimeout(
    timeoutAbort,
    tools ? opts.timeouts.totalWithToolsMs : opts.timeouts.totalMs,
  );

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
  let finish: Extract<Part, { type: 'finish' }> | undefined;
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
          if (!toolCalls) break;
          if (part.type === 'tool-call') {
            // Forgotten here: a later step may use the id again.
            const counted = written.delete(part.toolCallId);
            received(counted ? '' : valueText(part.input));
          }
          if (part.type === 'tool-result' && part.preliminary) break;
          const tool =
            part.type === 'tool-call'
              ? toolCalls.record(part, reading)
              : toolCalls.recordEnd(part);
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

  await toolCalls?.close();
  const settled =
    toolCalls?.settle({
      cutOff: signal.aborted,
      waits:
        !signal.aborted &&
        !failure &&
        // The reasons with which the SDK runs tools; with others a call may be cut.
        (finish?.finishReason === 'tool-calls' ||
          finish?.finishReason === 'stop'),
    }) ?? [];
  for (const tool of settled) emit(toStreamPart(tool));
  for (const part of parts) {
    if (part.type === 'text') part.text = storableText(part.text);
  }

  // Only a call that waits is left open.
  const waiting = settled.some((tool) => tool.state === 'input-available');
  if (signal.aborted) {
    failure = abortFailure(signal);
  } else if (!waiting && toolCalls?.brokenOff) {
    failure ??= { error: new AnswerFailure('a call that asks cannot wait') };
  }
  let status: StoredAssistant['status'];
  let errorCode: ErrorCode | undefined;
  let last: Part | undefined;
  if (failure) {
    status = 'error';
    errorCode = answerErrorCode(failure.error);
    last = { type: 'error', error: failure.error };
  } else if (signal.aborted) {
    status = 'stopped';
  } else {
    status = waiting ? 'waiting' : 'complete';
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
