// Runs as a process of its own (src/modules/attachments/pdf-text.ts): a hostile file must
// neither hold up the server nor take its memory. What PDF.js unpacks lies outside the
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

async function main({ bytes, maxChars, maxPages, maxRss }) {
  const guard = new Worker(new URL(import.meta.url), { workerData: { maxRss } });
  await new Promise((resolve) => guard.once('online', resolve));
  const result = await read(bytes, maxChars, maxPages).catch(() => null);
  process.send(result, () => process.exit());
}

async function read(bytes, maxChars, maxPages) {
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
