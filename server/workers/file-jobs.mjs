// Runs as a process of its own (src/modules/attachments/file-jobs.ts): a hostile file must
// neither hold up the server nor take its memory. What PDF.js or a zip file unpacks to lies outside the
// JavaScript heap, where no limit of Node holds, so a thread looks at the whole process and
// ends it.
import { isMainThread, Worker, workerData } from 'node:worker_threads';

if (isMainThread) {
  process.once('message', (job) => void main(job));
  process.once('disconnect', () => process.exit());
} else {
  setInterval(() => {
    if (process.memoryUsage.rss() > workerData.maxRss) {
      process.kill(process.pid, 'SIGKILL');
    }
  }, 10);
}

async function main({ maxRss, ...job }) {
  const guard = new Worker(new URL(import.meta.url), {
    workerData: { maxRss },
  });
  await new Promise((resolve) => guard.once('online', resolve));
  const result = await JOBS[job.kind](job).catch(() => null);
  process.send(result, () => process.exit());
}

const office = () => import('@ai-chatbot/shared/office');

/** What the caller asked for and cannot have, said to the AI. */
async function orProblem(run) {
  const { EditError } = await office();
  try {
    return await run();
  } catch (error) {
    if (error instanceof EditError) return { problem: error.message };
    throw error;
  }
}

const JOBS = {
  read: (job) =>
    job.format === 'pdf'
      ? readPdf(job)
      : office().then(({ unpack }) => textOf(unpack(job.bytes), job)),
  look: (job) => orProblem(() => look(job)),
  edit: (job) => orProblem(() => edit(job)),
  create: (job) => orProblem(() => create(job)),
};

async function textOf(parts, { format, maxChars }) {
  const { excelText, wordText } = await office();
  const text = format === 'docx' ? wordText(parts) : excelText(parts, maxChars);
  // Enough to tell that there is more.
  return { text: text.slice(0, maxChars + 1), cut: false };
}

async function look({ format, bytes, from, sheet, maxChars }) {
  const { EditError, sheetText, unpack, wordOutline } = await office();
  const parts = unpack(bytes);
  if (format === 'docx') return { text: wordOutline(parts, from, maxChars) };
  const text = sheetText(parts, sheet, from, maxChars);
  if (text === null) {
    throw new EditError(`there is no sheet ${JSON.stringify(sheet)}`);
  }
  return { text };
}

async function edit(job) {
  const { editExcel, editWord, ExcelBook, readWord, unpack, writeWord } =
    await office();
  const parts = unpack(job.bytes);
  if (job.format === 'docx') {
    const { parts: written, losses } = writeWord(
      parts,
      editWord(readWord(parts), job.edits),
    );
    return packed(written, losses, job);
  }
  const book = new ExcelBook(parts);
  editExcel(book, job.edits);
  return packed(book.save(), [...book.losses], job);
}

async function create(job) {
  const { createExcel, emptyWord, parseMarkdown, writeWord } = await office();
  const parts =
    job.format === 'docx'
      ? writeWord(emptyWord(), parseMarkdown(job.text)).parts
      : createExcel(job.sheets).save();
  return packed(parts, [], job);
}

async function packed(parts, losses, job) {
  const { pack } = await office();
  return { bytes: pack(parts), losses, ...(await textOf(parts, job)) };
}

async function readPdf({ bytes, maxChars, maxPages }) {
  const { getDocumentProxy } = await import('unpdf');
  // A plain array of its own: PDF.js takes the memory over.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), {
    maxImageSize: 16_777_216,
    verbosity: 0,
  });
  const pages = Math.min(pdf.numPages, maxPages);
  let text = '';
  let at = 1;
  for (; at <= pages && text.length <= maxChars; at++) {
    const page = await pdf.getPage(at);
    const { items } = await page.getTextContent();
    const written = items
      .map((item) => (item.str ?? '') + (item.hasEOL ? '\n' : ''))
      .join('')
      .trim();
    if (written) text += (text ? '\n\n' : '') + written;
    page.cleanup();
  }
  // Enough to tell that there is more; a page can be far longer.
  return { text: text.slice(0, maxChars + 1), cut: at <= pdf.numPages };
}
