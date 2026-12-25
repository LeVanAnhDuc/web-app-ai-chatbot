import type { DynamicToolUIPart, TextStreamPart, ToolSet } from 'ai';
import type { ToolOutcome } from '@ai-chatbot/shared';
import { cutWithNote, storableJson } from '../../common/text/storable.js';
import { ToolFailure } from '../plugins/tool-failure.js';

export type ToolPart = DynamicToolUIPart;

/**
 * A stored answer that used tools, in order, in the shape of the UI messages: the
 * client shows a stored answer and a streaming one with the same code.
 */
export type AnswerPart =
  { type: 'step-start' } | { type: 'text'; text: string } | DynamicToolUIPart;

type StreamPart = TextStreamPart<ToolSet>;
type ToolStreamPart = Extract<
  StreamPart,
  { type: 'tool-call' | 'tool-result' | 'tool-error' }
>;

/** The errors of a tool that never gave a result, as the model is told them. */
export const UNFINISHED = 'Stopped before it finished.';
export const NOT_RUN = 'It was not run.';
export const UNCERTAIN =
  'The call was cut off; it is not known whether it was done.';
export const DENIED = 'The user declined this call, so nothing was done.';

/** jsonb rejects U+0000 and lone surrogates: without this the answer is lost. */
export const storableText = (text: string) =>
  text.replaceAll('\u0000', '').toWellFormed();

export function isToolPart(part: { type: string }): part is DynamicToolUIPart {
  return part.type === 'dynamic-tool';
}

export function hasTools(parts: { type: string }[]): boolean {
  return parts.some(isToolPart);
}

/** What the browser is told about the tool: `ToolStepInfo`, without our own notes. */
function shownInfo({ toolMetadata }: ToolPart): ToolPart['toolMetadata'] {
  if (!toolMetadata || !('writesAsk' in toolMetadata)) return toolMetadata;
  const info = { ...toolMetadata };
  delete info.writesAsk;
  return info;
}

/**
 * For the browser: what a provider attached to a tool call stays on the server, and so
 * does what we noted for ourselves.
 */
export function withoutProviderData(parts: AnswerPart[]): AnswerPart[] {
  return parts.map((part) => {
    if (!isToolPart(part)) return part;
    const copy: Record<string, unknown> = { ...part };
    delete copy.callProviderMetadata;
    delete copy.resultProviderMetadata;
    copy.toolMetadata = shownInfo(part);
    return copy as DynamicToolUIPart;
  });
}

/** What counts of a tool value: a text itself, anything else as JSON. */
export function valueText(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
}

/** Cuts what each tool gave back, its error too, to `maxChars`. */
export function shrinkResults(
  parts: AnswerPart[],
  maxChars: number,
): AnswerPart[] {
  return parts.map((part) => {
    if (!isToolPart(part)) return part;
    if (part.state === 'output-error') {
      return { ...part, errorText: cutWithNote(part.errorText, maxChars) };
    }
    if (part.state !== 'output-available') return part;
    const text = valueText(part.output);
    return text.length > maxChars
      ? { ...part, output: cutWithNote(text, maxChars) }
      : part;
  });
}

/** Providers want an object; the arguments of a broken call can be anything. */
function argumentsOf(input: unknown): unknown {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
    ? storableJson(input)
    : {};
}

/** The very text the SDK gives the model for a failed tool. */
function errorTextOf(error: unknown): string {
  if (error === undefined || error === null) return 'unknown error';
  return error instanceof Error ? error.toString() : valueText(error);
}

/**
 * Records what the stream says about a tool. Returns the part as it is now, or
 * undefined when the answer has no such call waiting.
 */
export function recordTool(
  parts: AnswerPart[],
  event: ToolStreamPart,
): DynamicToolUIPart | undefined {
  const toolCallId = storableJson(event.toolCallId);
  const toolName = storableJson(event.toolName);
  if (event.type === 'tool-call') {
    const part: DynamicToolUIPart = {
      type: 'dynamic-tool',
      toolName,
      toolCallId,
      ...(event.toolMetadata
        ? { toolMetadata: storableJson(event.toolMetadata) }
        : {}),
      state: 'input-available',
      input: argumentsOf(event.input),
      ...(event.providerMetadata
        ? { callProviderMetadata: storableJson(event.providerMetadata) }
        : {}),
    };
    parts.push(part);
    return part;
  }
  // The newest one: some providers use an id again in a later step.
  const at = parts.findLastIndex(
    (p) =>
      isToolPart(p) &&
      p.toolCallId === toolCallId &&
      p.toolName === toolName &&
      p.state === 'input-available',
  );
  if (at < 0) return undefined;
  const open = parts[at] as DynamicToolUIPart;
  const part =
    event.type === 'tool-result'
      ? finishCall(open, event.output)
      : failCall(open, event.error);
  parts[at] = part;
  return part;
}

function settled(
  part: DynamicToolUIPart,
  result:
    | { state: 'output-available'; output: unknown }
    | { state: 'output-error'; errorText: string },
): DynamicToolUIPart {
  return { ...part, ...result } as DynamicToolUIPart;
}

/** Notes on a call why it has no result: the browser and the server go by it. */
export function withOutcome(part: ToolPart, outcome: ToolOutcome): ToolPart {
  return { ...part, toolMetadata: { ...part.toolMetadata, outcome } };
}

/** The call as one that failed with `errorText`. */
export function endCall(
  part: ToolPart,
  errorText: string,
  outcome?: ToolOutcome,
): ToolPart {
  const ended = settled(part, { state: 'output-error', errorText });
  return outcome ? withOutcome(ended, outcome) : ended;
}

/** The call with what the tool gave back. */
export function finishCall(part: ToolPart, output: unknown): ToolPart {
  return settled(part, {
    state: 'output-available',
    output: storableJson(output ?? null) as unknown,
  });
}

/** The call with what the tool threw. */
export function failCall(part: ToolPart, error: unknown): ToolPart {
  return endCall(
    part,
    storableJson(errorTextOf(error)),
    error instanceof ToolFailure ? error.outcome : undefined,
  );
}

/** A call without a result: it waits, unless the answer is still being written. */
export function isOpenCall(part: AnswerPart): part is ToolPart {
  return isToolPart(part) && part.state === 'input-available';
}

/** The calls that wait, as the user having declined them. */
export function declineOpen(parts: AnswerPart[]): AnswerPart[] {
  return parts.map((part) =>
    isOpenCall(part) ? endCall(part, DENIED, 'denied') : part,
  );
}

/**
 * The stream part that brings the browser to the state of a recorded one. Made
 * from the record, so both hold the same and no provider data gets in.
 */
export function toStreamPart(part: DynamicToolUIPart): StreamPart {
  const { toolName, toolCallId, input } = part;
  const toolMetadata = shownInfo(part);
  const tool = { toolName, toolCallId, toolMetadata, input, dynamic: true };
  if (part.state === 'output-available') {
    return {
      ...tool,
      type: 'tool-result',
      output: part.output,
    } as StreamPart;
  }
  if (part.state === 'output-error') {
    return { ...tool, type: 'tool-error', error: part.errorText } as StreamPart;
  }
  return { ...tool, type: 'tool-call' } as StreamPart;
}
