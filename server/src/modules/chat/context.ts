import type { ModelMessage, ToolResultPart, UIMessage } from 'ai';
import { cutWithNote } from '../../common/text/storable.js';
import {
  hasTools,
  isToolPart,
  shrinkResults,
  valueText,
} from './answer-parts.js';
import type { AnswerPart } from './answer-parts.js';

/** What a tool result keeps once it is no longer the newest thing. */
const OLD_RESULT_MAX = 2_000;
/** All tool results of the running answer in one model call. */
const RUNNING_RESULTS_MAX = 48_000;

/** The characters a message sends: text, tool arguments and tool results. */
function sizeOf(message: UIMessage): number {
  let size = 0;
  for (const part of message.parts) {
    if (part.type === 'text') size += part.text.length;
    else if (isToolPart(part)) {
      size += valueText(part.input).length;
      if (part.state === 'output-available') {
        size += valueText(part.output).length;
      } else if (part.state === 'output-error') {
        size += part.errorText.length;
      }
    }
  }
  return size;
}

function isErrored(message: UIMessage): boolean {
  const meta = message.metadata as { status?: string } | undefined;
  return meta?.status === 'error';
}

/**
 * The history sent to the model (spec 5.3). Error and empty messages are not
 * context, unless tools ran in them: the model has to know what was done. Tool
 * results are cut first. The oldest messages are dropped until the rest fits the
 * budget, but the last message always stays, so one oversized prompt is still
 * answered. The context never starts with an assistant turn (providers such as
 * Gemini reject that), so a leading one left by the trim is dropped too.
 */
export function buildContext(
  history: UIMessage[],
  budgetChars: number,
): UIMessage[] {
  const usable = history
    .filter((m) => hasTools(m.parts) || (!isErrored(m) && sizeOf(m) > 0))
    .map((m) =>
      hasTools(m.parts)
        ? {
            ...m,
            parts: shrinkResults(m.parts as AnswerPart[], OLD_RESULT_MAX),
          }
        : m,
    );
  let total = 0;
  const kept: UIMessage[] = [];
  for (let i = usable.length - 1; i >= 0; i--) {
    const message = usable[i]!;
    total += sizeOf(message);
    if (kept.length > 0 && total > budgetChars) break;
    kept.push(message);
  }
  kept.reverse();
  while (kept.length > 1 && kept[0]!.role === 'assistant') kept.shift();
  return kept;
}

/** The text of a tool result as the model gets it. */
export function resultText({ output }: ToolResultPart): string {
  return 'value' in output ? valueText(output.value) : '';
}

/**
 * The messages of the next model call of a running answer, which start at `from`:
 * when its tool results are too much together, the oldest are cut until they fit.
 */
export function fitResults(
  messages: ModelMessage[],
  from: number,
): ModelMessage[] {
  const results = messages
    .slice(from)
    .flatMap((m) => (m.role === 'tool' ? m.content : []))
    .filter((p) => p.type === 'tool-result');
  let total = results.reduce((sum, r) => sum + resultText(r).length, 0);
  const short = new Map<unknown, ToolResultPart>();
  for (const result of results) {
    if (total <= RUNNING_RESULTS_MAX) break;
    const text = resultText(result);
    if (text.length <= OLD_RESULT_MAX) continue;
    const value = cutWithNote(text, OLD_RESULT_MAX);
    const type = result.output.type.startsWith('error') ? 'error-text' : 'text';
    short.set(result, { ...result, output: { type, value } });
    total -= text.length - value.length;
  }
  if (short.size === 0) return messages;
  return messages.map((m) =>
    m.role === 'tool'
      ? { ...m, content: m.content.map((p) => short.get(p) ?? p) }
      : m,
  );
}
