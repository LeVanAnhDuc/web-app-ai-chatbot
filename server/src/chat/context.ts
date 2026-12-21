import type { UIMessage } from 'ai';

function textOf(message: UIMessage): string {
  return message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('');
}

function isErrored(message: UIMessage): boolean {
  const meta = message.metadata as { status?: string } | undefined;
  return meta?.status === 'error';
}

/**
 * The history sent to the model (spec 5.3). Error and empty messages are not
 * context; the oldest messages are dropped until the text fits the budget, but
 * the last message always stays, so one oversized prompt is still answered.
 * The context never starts with an assistant turn (providers such as Gemini
 * reject that), so a leading one left by the trim is dropped too.
 */
export function buildContext(
  history: UIMessage[],
  budgetChars: number,
): UIMessage[] {
  const usable = history.filter((m) => !isErrored(m) && textOf(m).length > 0);
  let total = 0;
  const kept: UIMessage[] = [];
  for (let i = usable.length - 1; i >= 0; i--) {
    const message = usable[i]!;
    total += textOf(message).length;
    if (kept.length > 0 && total > budgetChars) break;
    kept.push(message);
  }
  kept.reverse();
  while (kept.length > 1 && kept[0]!.role === 'assistant') kept.shift();
  return kept;
}
