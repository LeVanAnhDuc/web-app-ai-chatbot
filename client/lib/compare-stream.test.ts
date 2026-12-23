import type { CompareEvent } from '@ai-chatbot/shared';
import { describe, expect, it } from 'vitest';
import { readCompareStream } from './compare-stream';

const EVENTS: CompareEvent[] = [
  {
    type: 'start',
    compareId: 'c1',
    sides: [
      { messageId: 'l', modelId: 'a' },
      { messageId: 'r', modelId: 'b' },
    ],
  },
  { type: 'delta', side: 0, text: 'Tiếng Việt\n\nđoạn hai' },
  { type: 'end', side: 1, status: 'error', errorCode: 'PROVIDER_TIMEOUT' },
  { type: 'done' },
];
const bytes = new TextEncoder().encode(
  EVENTS.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''),
);

function response(size: number): Response {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
        controller.close();
      },
    }),
  );
}

describe('readCompareStream', () => {
  // One byte at a time also cuts inside a Vietnamese letter.
  it.each([1, 7, 64, 10_000])('reads events split into chunks of %i bytes', async (size) => {
    const seen: CompareEvent[] = [];
    await readCompareStream(response(size), (e) => seen.push(e));
    expect(seen).toEqual(EVENTS);
  });

  it('drops an event that was cut off by a lost connection', async () => {
    const seen: CompareEvent[] = [];
    const cut = new Response(bytes.slice(0, bytes.length - 5));
    await readCompareStream(cut, (e) => seen.push(e));
    expect(seen).toEqual(EVENTS.slice(0, 3));
  });
});
