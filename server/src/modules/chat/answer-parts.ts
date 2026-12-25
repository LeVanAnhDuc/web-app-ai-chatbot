import type { DynamicToolUIPart, TextStreamPart, ToolSet } from 'ai';
import { cutWithNote, storableJson } from '../../common/text/storable.js';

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

/** The errors of a tool that never gave a result. */
const UNFINISHED = 'Stopped before it finished.';
const NOT_RUN = 'It was not run.';

export function isToolPart(part: { type: string }): part is DynamicToolUIPart {
  return part.type === 'dynamic-tool';
}

export function hasTools(parts: { type: string }[]): boolean {
  return parts.some(isToolPart);
}

/** For the browser: what a provider attached to a tool call stays on the server. */
export function withoutProviderData(parts: AnswerPart[]): AnswerPart[] {
  return parts.map((part) => {
    if (!isToolPart(part)) return part;
    const copy: Record<string, unknown> = { ...part };
    delete copy.callProviderMetadata;
    delete copy.resultProviderMetadata;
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
  if (event.type === 'tool-call') {
    const part: DynamicToolUIPart = {
      type: 'dynamic-tool',
      toolName: storableJson(event.toolName),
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
      p.state === 'input-available',
  );
  if (at < 0) return undefined;
  const part = settled(
    parts[at] as DynamicToolUIPart,
    event.type === 'tool-result'
      ? {
          state: 'output-available',
          output: storableJson(event.output ?? null) as unknown,
        }
      : {
          state: 'output-error',
          errorText: storableJson(errorTextOf(event.error)),
        },
  );
  parts[at] = part;
  return part;
}

function settled(
  part: DynamicToolUIPart,
  outcome:
    | { state: 'output-available'; output: unknown }
    | { state: 'output-error'; errorText: string },
): DynamicToolUIPart {
  return { ...part, ...outcome } as DynamicToolUIPart;
}

/**
 * The answer is over: a tool without a result will not get one. Returns those.
 * `cutOff`: a stop or a timeout ended the answer. Otherwise the model's own turn
 * ended in a way that runs no tools, such as its length limit.
 */
export function settleTools(
  parts: AnswerPart[],
  cutOff: boolean,
): DynamicToolUIPart[] {
  const failed: DynamicToolUIPart[] = [];
  for (const [i, part] of parts.entries()) {
    if (!isToolPart(part) || part.state !== 'input-available') continue;
    const ended = settled(part, {
      state: 'output-error',
      errorText: cutOff ? UNFINISHED : NOT_RUN,
    });
    parts[i] = ended;
    failed.push(ended);
  }
  return failed;
}

/**
 * The stream part that brings the browser to the state of a recorded one. Made
 * from the record, so both hold the same and no provider data gets in.
 */
export function toStreamPart(part: DynamicToolUIPart): StreamPart {
  const { toolName, toolCallId, toolMetadata, input } = part;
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
