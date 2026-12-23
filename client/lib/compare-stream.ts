import type { CompareEvent } from '@ai-chatbot/shared';

const PREFIX = 'data: ';

/**
 * Reads a `POST /chat/compare` stream to its end. Rejects when the connection breaks or is
 * aborted. A stream may also just end: only a `done` event says that it was complete.
 */
export async function readCompareStream(
  res: Response,
  onEvent: (e: CompareEvent) => void,
): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    // JSON escapes line breaks, so a blank line is always the end of an event.
    const blocks = (rest + decoder.decode(value, { stream: true })).split('\n\n');
    rest = blocks.pop() ?? '';
    for (const block of blocks) {
      if (block.startsWith(PREFIX)) onEvent(JSON.parse(block.slice(PREFIX.length)) as CompareEvent);
    }
  }
}
