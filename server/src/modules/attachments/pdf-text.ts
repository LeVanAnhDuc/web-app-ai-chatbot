import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ApiException } from '../../common/exceptions/api-exception.js';

export const PDF_LIMITS = {
  ms: 15_000,
  pages: 200,
  /** Of the whole process that reads it. */
  rssBytes: 400 * 1024 * 1024,
};
/** At the same time in the whole server; others wait for their turn. */
const RUNNING_MAX = 2;
/** Each one that waits holds its file in memory. */
const WAITING_MAX = 12;

// The same distance from src/ and from dist/.
const WORKER = fileURLToPath(
  new URL('../../../workers/pdf-text.mjs', import.meta.url),
);

type PdfText = { text: string; cut: boolean };

let running = 0;
const waiting: (() => void)[] = [];

/**
 * The text of a PDF; null when it cannot be read: broken, locked, too much work, or nobody
 * waits for it any more (`signal`). 429 when too many are waiting.
 */
export async function pdfText(
  bytes: Uint8Array,
  maxChars: number,
  {
    signal,
    ...limits
  }: Partial<typeof PDF_LIMITS> & {
    signal?: AbortSignal;
  } = {},
): Promise<PdfText | null> {
  if (running < RUNNING_MAX) running++;
  else {
    if (waiting.length >= WAITING_MAX) {
      throw new ApiException(429, { code: 'RATE_LIMITED' });
    }
    if (!(await myTurn(signal))) return null;
  }
  try {
    if (signal?.aborted) return null;
    return await readInProcess(
      bytes,
      maxChars,
      { ...PDF_LIMITS, ...limits },
      signal,
    );
  } finally {
    // The turn goes to the next one, or back.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/** False when `signal` ended the wait: that one has no turn to give on. */
function myTurn(signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const start = () => {
      signal?.removeEventListener('abort', leave);
      resolve(true);
    };
    const leave = () => {
      waiting.splice(waiting.indexOf(start), 1);
      resolve(false);
    };
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    waiting.push(start);
    signal?.addEventListener('abort', leave, { once: true });
  });
}

function readInProcess(
  bytes: Uint8Array,
  maxChars: number,
  limits: typeof PDF_LIMITS,
  signal?: AbortSignal,
): Promise<PdfText | null> {
  return new Promise((resolve) => {
    const child = fork(WORKER, {
      // No keys for code that reads files of strangers.
      env: {},
      execArgv: ['--max-old-space-size=256'],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    const end = (result: PdfText | null) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve(result);
      child.kill('SIGKILL');
    };
    const stop = () => end(null);
    const timer = setTimeout(stop, limits.ms);
    signal?.addEventListener('abort', stop, { once: true });
    child.once('message', (result) => end(result as PdfText | null));
    child.once('error', stop);
    child.once('exit', stop);
    child.send(
      {
        bytes,
        maxChars,
        maxPages: limits.pages,
        maxRss: limits.rssBytes,
      },
      (err) => err && stop(),
    );
  });
}
