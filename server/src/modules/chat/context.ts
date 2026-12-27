import type { ModelMessage, ToolResultPart, UIMessage } from 'ai';
import { findPages, pageKey } from '@ai-chatbot/shared';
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
const LEFT_OUT = '[left out: too many results]';
/** A shorter piece of a result says too little: it is left out instead. */
const PIECE_MIN = 200;

/**
 * The characters a message sends: text, tool arguments and tool results, of which
 * each counts at most `resultMax`.
 */
function sizeOf(message: UIMessage, resultMax = Infinity): number {
  let size = 0;
  for (const part of message.parts) {
    if (part.type === 'text') size += part.text.length;
    else if (isToolPart(part)) {
      size += valueText(part.input).length;
      if (part.state === 'output-available') {
        size += Math.min(valueText(part.output).length, resultMax);
      } else if (part.state === 'output-error') {
        size += Math.min(part.errorText.length, resultMax);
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
 * An answer that used tools, made to fit `room` characters. Its results give way
 * first, from the oldest on, and each call keeps one: providers refuse a call
 * without a result. When the arguments are still too much, only the text is left;
 * undefined when there is none.
 */
function fitAnswer(message: UIMessage, room: number): UIMessage | undefined {
  let over = sizeOf(message) - room;
  if (over <= 0) return message;
  const parts = message.parts.map((part) => {
    if (over <= 0 || !isToolPart(part)) return part;
    const failed = part.state === 'output-error';
    if (!failed && part.state !== 'output-available') return part;
    const text = failed ? part.errorText : valueText(part.output);
    const max = text.length - over;
    const value = max >= PIECE_MIN ? cutWithNote(text, max) : LEFT_OUT;
    if (value.length >= text.length) return part;
    over -= text.length - value.length;
    return failed ? { ...part, errorText: value } : { ...part, output: value };
  });
  if (over <= 0) return { ...message, parts };
  const texts = message.parts.filter((p) => p.type === 'text' && p.text);
  return texts.length > 0 ? { ...message, parts: texts } : undefined;
}

/**
 * Pages in the answers (artifacts design): the newest version of each stays as it is,
 * and those that fit `referenceChars` together, from the newest on, are `free`: a page
 * would push the talk about it out of the context. Older versions become a note.
 */
function sparePages(
  history: UIMessage[],
  referenceChars: number,
): { history: UIMessage[]; free: Map<string, number> } {
  const free = new Map<string, number>();
  const seen = new Set<string>();
  let room = referenceChars;
  const spared = history
    .toReversed()
    .map((message) => {
      if (message.role !== 'assistant') return message;
      let changed = false;
      const parts = message.parts
        .toReversed()
        .map((part) => {
          if (part.type !== 'text') return part;
          let { text } = part;
          for (const page of findPages(text).toReversed()) {
            const key = pageKey(page);
            const size = page.end - page.start;
            if (seen.has(key)) {
              changed = true;
              const note = `[an older version of the page ${JSON.stringify(page.title)}, left out]`;
              text = text.slice(0, page.start) + note + text.slice(page.end);
            } else if (size <= room) {
              room -= size;
              free.set(message.id, (free.get(message.id) ?? 0) + size);
            }
            seen.add(key);
          }
          return changed ? { ...part, text } : part;
        })
        .toReversed();
      return changed ? { ...message, parts } : message;
    })
    .toReversed();
  return { history: spared, free };
}

/**
 * The history sent to the model (spec 5.3). Error and empty messages are not
 * context, unless tools ran in them: the model has to know what was done. Tool
 * results are cut first, and further to leave room for the question before their
 * answer and for the messages older than that, for those at most half of the
 * budget: a long chat does not wipe out every result. The oldest messages are
 * dropped until the rest fits the budget, but the last message always stays, so one
 * oversized prompt is still answered. The context never starts with an assistant
 * turn (providers such as Gemini reject that), so a leading one left by the trim is
 * dropped too. Pages come on top of the budget, up to `referenceChars` (`sparePages`).
 */
export function buildContext(
  stored: UIMessage[],
  budgetChars: number,
  referenceChars = 0,
): UIMessage[] {
  const { history, free } = sparePages(
    stored.filter((m) => hasTools(m.parts) || !isErrored(m)),
    referenceChars,
  );
  const freeOf = ({ id }: UIMessage) => free.get(id) ?? 0;
  const costOf = (message: UIMessage, resultMax?: number) =>
    sizeOf(message, resultMax) - freeOf(message);
  const usable = history
    .filter((m) => hasTools(m.parts) || sizeOf(m) > 0)
    .map((m) =>
      hasTools(m.parts)
        ? {
            ...m,
            parts: shrinkResults(m.parts as AnswerPart[], OLD_RESULT_MAX),
          }
        : m,
    );
  /** What the messages before each index cost with their results left out. */
  const olderThan = [0];
  for (const message of usable) {
    olderThan.push(olderThan.at(-1)! + costOf(message, LEFT_OUT.length));
  }
  let total = 0;
  const kept: UIMessage[] = [];
  for (let i = usable.length - 1; i >= 0; i--) {
    let message = usable[i]!;
    if (kept.length > 0 && hasTools(message.parts)) {
      // Without its question an answer would lead the context and be dropped.
      const before = usable[i - 1];
      const asked = before?.role === 'user';
      const room = budgetChars - total - (asked ? costOf(before) : 0);
      const older = Math.min(olderThan[asked ? i - 1 : i]!, budgetChars / 2);
      // Older messages take the place of results, never of calls or text.
      const shortest = Math.min(room, costOf(message, LEFT_OUT.length));
      const fitted = fitAnswer(
        message,
        Math.max(Math.floor(room - older), shortest) + freeOf(message),
      );
      if (!fitted) continue;
      message = fitted;
    }
    total += costOf(message);
    if (kept.length > 0 && total > budgetChars) break;
    kept.push(message);
  }
  kept.reverse();
  while (kept.length > 1 && kept[0]!.role === 'assistant') kept.shift();
  return kept;
}

/**
 * For a model that cannot use tools: one that sees calls in the history tends to make
 * one itself. Only what was written stays, and the last message is the question.
 */
export function withoutToolCalls(messages: ModelMessage[]): ModelMessage[] {
  const kept = messages.flatMap((message): ModelMessage[] => {
    if (message.role === 'tool') return [];
    if (message.role !== 'assistant' || typeof message.content === 'string') {
      return [message];
    }
    const content = message.content.filter((p) => p.type === 'text');
    return content.some((p) => p.text.trim()) ? [{ ...message, content }] : [];
  });
  while (kept.at(-1)?.role === 'assistant') kept.pop();
  return kept;
}

/** The text of a tool result as the model gets it. */
export function resultText({ output }: ToolResultPart): string {
  return 'value' in output ? valueText(output.value) : '';
}

/**
 * The messages of the next model call of a running answer, which start at `from`.
 * When its tool results are too much together, the oldest are cut until they fit,
 * and when that is not enough, the oldest are left out. Each call keeps a result:
 * providers refuse one without.
 */
export function fitResults(
  messages: ModelMessage[],
  from: number,
): ModelMessage[] {
  const results = messages
    .slice(from)
    .flatMap((m) => (m.role === 'tool' ? m.content : []))
    .filter((p) => p.type === 'tool-result')
    .map((part) => ({ part, text: resultText(part) }));
  let total = results.reduce((sum, { text }) => sum + text.length, 0);
  if (total <= RUNNING_RESULTS_MAX) return messages;

  const short = new Map<unknown, ToolResultPart>();
  const shorten = (to: (text: string) => string) => {
    for (const result of results) {
      if (total <= RUNNING_RESULTS_MAX) return;
      const value = to(result.text);
      if (value.length >= result.text.length) continue;
      total -= result.text.length - value.length;
      result.text = value;
      const { output } = result.part;
      const type = output.type.startsWith('error') ? 'error-text' : 'text';
      short.set(result.part, { ...result.part, output: { type, value } });
    }
  };
  shorten((text) => cutWithNote(text, OLD_RESULT_MAX));
  shorten(() => LEFT_OUT);
  return messages.map((m) =>
    m.role === 'tool'
      ? { ...m, content: m.content.map((p) => short.get(p) ?? p) }
      : m,
  );
}
