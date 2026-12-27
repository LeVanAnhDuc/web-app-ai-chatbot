import type { Request } from 'express';

/**
 * A body that no parser takes, or null when it is over `max`. One that is too large is read
 * to its end, up to a point: a browser that is answered while it still sends sees a broken
 * connection, not the answer.
 */
export async function readBody(
  req: Request,
  max: number,
): Promise<Buffer | null> {
  let chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 3 * max) break;
    if (size > max) chunks = [];
    else chunks.push(chunk);
  }
  return size > max ? null : Buffer.concat(chunks);
}
