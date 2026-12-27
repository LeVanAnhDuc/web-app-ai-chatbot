'use client';

import type { SheetInfo, Workbook } from '@ai-chatbot/shared/office';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { CellGrid, SheetTabs } from '@/components/CellGrid';
import { LoadState } from '@/components/LoadState';
import { useFormats } from '@/hooks/useFormats';

type Office = typeof import('@ai-chatbot/shared/office');

/** More than this is for Excel itself. */
const ROWS_MAX = 20_000;
const COLS_MAX = 100;
/** The sheets of an Excel file, one at a time. */
export function SheetGrid({ blob }: { blob: Blob }) {
  const t = useTranslations('files');
  const { formatCount } = useFormats();
  const [opened, setOpened] = useState<{ office: Office; book: Workbook } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [at, setAt] = useState(0);

  useEffect(() => {
    let gone = false;
    async function open() {
      const [office, bytes] = await Promise.all([
        import('@ai-chatbot/shared/office'),
        blob.arrayBuffer(),
      ]);
      const book = office.readExcel(office.unpack(new Uint8Array(bytes)));
      if (!gone) setOpened({ office, book });
    }
    open().catch(() => {
      if (!gone) setFailed(true);
    });
    return () => {
      gone = true;
    };
  }, [blob, attempt]);

  const info: SheetInfo | undefined = opened?.book.sheets[at];
  const sheet = useMemo(
    () => (opened && info ? opened.book.read(info, { rows: ROWS_MAX, cols: COLS_MAX }) : null),
    [opened, info],
  );

  if (!opened) {
    return (
      <div className="px-3">
        <LoadState
          failed={failed}
          message={t('openFailed')}
          onRetry={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }
  return (
    <>
      <SheetTabs sheets={opened.book.sheets} at={at} onSelect={setAt} />
      {!sheet || sheet.rows.length === 0 ? (
        <p className="text-muted-foreground p-4 text-sm">{t('sheetEmpty')}</p>
      ) : (
        <CellGrid key={at} sheet={sheet} columnName={opened.office.columnName} />
      )}
      {(sheet?.cut || info?.drawings) && (
        <p className="text-muted-foreground shrink-0 border-t px-3 py-2 text-xs">
          {[
            sheet?.cut &&
              t('sheetCut', { rows: formatCount(ROWS_MAX), cols: formatCount(COLS_MAX) }),
            info?.drawings && t('sheetDrawings'),
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}
    </>
  );
}
