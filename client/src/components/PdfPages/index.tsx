'use client';

import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { LoadState } from '@/components/LoadState';
import { openPdf } from '@/libs/pdf';

/** Of a page that was not measured yet: A4. */
const RATIO = 297 / 210;
/** Sharp enough on a phone, and no canvas of a hundred megabytes. */
const PIXEL_RATIO_MAX = 2;

/** One page, drawn while it is near the screen: a long file would not fit in memory. */
function Page({ pdf, number, root }: { pdf: PDFDocumentProxy; number: number; root: Element }) {
  const t = useTranslations('files');
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [ratio, setRatio] = useState(RATIO);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), {
      root,
      rootMargin: '100% 0px',
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near) return;
    let gone = false;
    let stop: (() => void) | undefined;
    async function draw() {
      const page = await pdf.getPage(number);
      if (gone || !canvas.current || !box.current) return;
      const natural = page.getViewport({ scale: 1 });
      setRatio(natural.height / natural.width);
      const pixels = Math.min(window.devicePixelRatio || 1, PIXEL_RATIO_MAX);
      const scale = (box.current.clientWidth * pixels) / natural.width;
      const viewport = page.getViewport({ scale });
      canvas.current.width = Math.floor(viewport.width);
      canvas.current.height = Math.floor(viewport.height);
      const task = page.render({ canvas: canvas.current, viewport });
      stop = () => task.cancel();
      await task.promise;
    }
    draw().catch(() => {
      if (!gone) setFailed(true);
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, [near, pdf, number]);

  return (
    <div
      ref={box}
      role="img"
      aria-label={t('page', { number, count: pdf.numPages })}
      style={{ aspectRatio: `1 / ${ratio}` }}
      className="shadow-float mx-auto w-full max-w-[860px] shrink-0 bg-white"
    >
      {near && !failed && <canvas ref={canvas} className="size-full" />}
      {failed && (
        <p className="flex size-full items-center justify-center text-sm text-black">
          {t('pageFailed', { number })}
        </p>
      )}
    </div>
  );
}

/** The pages of a PDF, one under the other. */
export function PdfPages({ blob }: { blob: Blob }) {
  const t = useTranslations('files');
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let gone = false;
    let close: (() => void) | undefined;
    async function open() {
      const task = await openPdf(blob);
      close = () => void task.destroy();
      if (gone) return close();
      const opened = await task.promise;
      if (!gone) setPdf(opened);
    }
    open().catch(() => {
      if (!gone) setFailed(true);
    });
    return () => {
      gone = true;
      close?.();
    };
  }, [blob, attempt]);

  return (
    <div
      ref={setRoot}
      // Scrolls with the keyboard too.
      tabIndex={0}
      aria-label={t('pages')}
      role="region"
      className="bg-background focus-visible:outline-ring flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      {pdf && root ? (
        Array.from({ length: pdf.numPages }, (_, i) => (
          <Page key={i} pdf={pdf} number={i + 1} root={root} />
        ))
      ) : (
        <LoadState
          failed={failed}
          message={t('openFailed')}
          onRetry={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
