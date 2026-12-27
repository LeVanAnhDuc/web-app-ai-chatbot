import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { FileFormat, OfficeLoss } from '@ai-chatbot/shared';
import type {
  ExcelEdit,
  OfficeFormat,
  WordEdit,
} from '@ai-chatbot/shared/office';
import { ApiException } from '../../common/exceptions/api-exception.js';

export const READ_LIMITS = {
  ms: 15_000,
  /** Of a PDF. */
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
  new URL('../../../workers/file-jobs.mjs', import.meta.url),
);

type FileText = { text: string; cut: boolean };
/** Said to the AI: what it asked for cannot be done. */
type Problem = { problem: string };
export type WrittenFile = FileText & {
  bytes: Uint8Array;
  losses: OfficeLoss[];
};

interface Jobs {
  read: { job: { format: FileFormat; bytes: Uint8Array }; result: FileText };
  /** A part of a file; `from`: a block of Word, a row of Excel. */
  look: {
    job: {
      format: OfficeFormat;
      bytes: Uint8Array;
      from: number;
      sheet?: string;
    };
    result: { text: string } | Problem;
  };
  edit: {
    job: { bytes: Uint8Array } & (
      | { format: 'docx'; edits: WordEdit[] }
      | { format: 'xlsx'; edits: ExcelEdit[] }
    );
    result: WrittenFile | Problem;
  };
  create: {
    job:
      | { format: 'docx'; text: string }
      | { format: 'xlsx'; sheets: { name: string; rows: string[][] }[] };
    result: WrittenFile | Problem;
  };
}

type Limits = Partial<typeof READ_LIMITS> & { signal?: AbortSignal };

let running = 0;
const waiting: (() => void)[] = [];

/** The text of a PDF, Word or Excel file. */
export const extractText = (
  format: FileFormat,
  bytes: Uint8Array,
  maxChars: number,
  limits?: Limits,
) => runFileJob('read', { format, bytes }, maxChars, limits);

/**
 * Work on a file in a process of its own; null when it cannot be done: the file is
 * broken or locked, it is too much work, or nobody waits for it any more (`signal`).
 * 429 when too many are waiting.
 */
export async function runFileJob<K extends keyof Jobs>(
  kind: K,
  job: Jobs[K]['job'],
  maxChars: number,
  { signal, ...limits }: Limits = {},
): Promise<Jobs[K]['result'] | null> {
  if (running < RUNNING_MAX) running++;
  else {
    if (waiting.length >= WAITING_MAX) {
      throw new ApiException(429, { code: 'RATE_LIMITED' });
    }
    if (!(await myTurn(signal))) return null;
  }
  try {
    if (signal?.aborted) return null;
    const { pages, ms, rssBytes } = { ...READ_LIMITS, ...limits };
    return (await inProcess(
      { ...job, kind, maxChars, maxPages: pages, maxRss: rssBytes },
      ms,
      signal,
    )) as Jobs[K]['result'] | null;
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

function inProcess(
  job: object,
  ms: number,
  signal?: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve) => {
    const child = fork(WORKER, {
      // No keys for code that reads files of strangers.
      env: {},
      execArgv: ['--max-old-space-size=256'],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    const end = (result: unknown) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve(result);
      child.kill('SIGKILL');
    };
    const stop = () => end(null);
    const timer = setTimeout(stop, ms);
    signal?.addEventListener('abort', stop, { once: true });
    child.once('message', end);
    child.once('error', stop);
    child.once('exit', stop);
    child.send(job, (err) => err && stop());
  });
}
