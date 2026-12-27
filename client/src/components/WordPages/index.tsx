'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { LoadState } from '@/components/LoadState';

/**
 * The document around a rendered file. It may load nothing, and without `allow-scripts` nothing
 * in it runs, whatever a stranger put into the file.
 */
const FRAME = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'"><style>
body{margin:0;padding:12px;box-sizing:border-box}
.docx-wrapper{background:none!important;padding:0!important;display:block!important;width:max-content;margin:0 auto}
.docx-wrapper>section.docx{margin:0 0 12px!important}
</style><body></body>`;

/** The pages of a Word file, close to how Word shows them. */
export function WordPages({ blob }: { blob: Blob }) {
  const t = useTranslations('files');
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = frame.current;
    const doc = element?.contentDocument;
    if (!ready || !element || !doc) return;
    let gone = false;
    let sizes: ResizeObserver | undefined;
    async function draw(doc: Document, element: HTMLIFrameElement) {
      const { renderAsync } = await import('docx-preview');
      const pages = document.createElement('div');
      await renderAsync(blob, pages, undefined, {
        useBase64URL: true,
        // Whole HTML files in the document.
        renderAltChunks: false,
      });
      if (gone) return;
      // A link in here leads nowhere.
      pages.querySelectorAll('a[href]').forEach((link) => link.removeAttribute('href'));
      doc.body.replaceChildren(doc.adoptNode(pages));
      doc.body.style.background = getComputedStyle(element).backgroundColor;
      const wrapper = doc.querySelector<HTMLElement>('.docx-wrapper');
      const width = wrapper?.scrollWidth ?? 0;
      sizes = new ResizeObserver(() => {
        // Never enlarged; a page is wider than a phone.
        const room = element.clientWidth - 40;
        if (wrapper && width) wrapper.style.zoom = String(Math.min(1, room / width));
      });
      sizes.observe(element);
      setState('shown');
    }
    draw(doc, element).catch(() => {
      if (!gone) setState('failed');
    });
    return () => {
      gone = true;
      sizes?.disconnect();
    };
  }, [blob, ready, attempt]);

  return (
    <>
      {state !== 'shown' && (
        <div className="px-3">
          <LoadState
            failed={state === 'failed'}
            message={t('openFailed')}
            onRetry={() => {
              setState('loading');
              setAttempt((n) => n + 1);
            }}
          />
        </div>
      )}
      <iframe
        ref={frame}
        title={t('document')}
        srcDoc={FRAME}
        sandbox="allow-same-origin"
        onLoad={() => setReady(true)}
        className={state === 'shown' ? 'bg-background min-h-0 flex-1 border-0' : 'invisible h-0'}
      />
    </>
  );
}
