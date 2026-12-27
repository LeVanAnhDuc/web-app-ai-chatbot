import type { PDFDocumentLoadingTask } from 'pdfjs-dist';

/** PDF.js is large: it comes with the first PDF that is opened. */
export async function openPdf(blob: Blob): Promise<PDFDocumentLoadingTask> {
  const [{ getDocument, GlobalWorkerOptions }, data] = await Promise.all([
    import('pdfjs-dist'),
    blob.arrayBuffer(),
  ]);
  GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
  // The same bound as on the server: a small file can unpack to a huge image.
  return getDocument({ data, maxImageSize: 16_777_216, verbosity: 0 });
}
