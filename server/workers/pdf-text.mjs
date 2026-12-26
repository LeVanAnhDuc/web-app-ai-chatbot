// Runs in a worker thread (src/modules/attachments/pdf-text.ts): PDF.js works on the event
// loop of whoever calls it, and a hostile file must not hold up the server.
import { parentPort, workerData } from 'node:worker_threads';
import { getDocumentProxy } from 'unpdf';

const { bytes, maxChars, maxPages } = workerData;

async function read() {
  const pdf = await getDocumentProxy(bytes, {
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
  return { text, cut: at <= pdf.numPages };
}

read().then(
  (result) => parentPort.postMessage(result),
  () => parentPort.postMessage(null),
);
