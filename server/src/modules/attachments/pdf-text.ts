import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

export const PDF_LIMITS = { ms: 15_000, pages: 200 };
/** At the same time in the whole server; others wait for their turn. */
const WORKERS_MAX = 2;

// The same distance from src/ and from dist/.
const WORKER = fileURLToPath(
  new URL('../../../workers/pdf-text.mjs', import.meta.url),
);

let running = 0;
const waiting: (() => void)[] = [];

/** The text of a PDF; null when it cannot be read: broken, locked, or too much work. */
export async function pdfText(
  bytes: Uint8Array,
  maxChars: number,
  limits = PDF_LIMITS,
): Promise<{ text: string; cut: boolean } | null> {
  if (running >= WORKERS_MAX) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else running++;
  try {
    return await readInWorker(bytes, maxChars, limits);
  } finally {
    // The turn goes to the next one, or back.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function readInWorker(
  bytes: Uint8Array,
  maxChars: number,
  limits: typeof PDF_LIMITS,
): Promise<{ text: string; cut: boolean } | null> {
  return new Promise((resolve) => {
    const worker = new Worker(WORKER, {
      workerData: {
        bytes: new Uint8Array(bytes),
        maxChars,
        maxPages: limits.pages,
      },
      // No keys for code that reads files of strangers.
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 256 },
      stdout: true,
      stderr: true,
    });
    const end = (result: { text: string; cut: boolean } | null) => {
      clearTimeout(timer);
      resolve(result);
      void worker.terminate();
    };
    const timer = setTimeout(() => end(null), limits.ms);
    worker.once('message', end);
    worker.once('error', () => end(null));
    worker.once('exit', () => end(null));
  });
}
