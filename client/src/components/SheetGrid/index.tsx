'use client';

import type { Sheet, SheetInfo, Workbook } from '@ai-chatbot/shared/office';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { LoadState } from '@/components/LoadState';
import { useFormats } from '@/hooks/useFormats';
import { cn } from '@/libs/utils';

type Office = typeof import('@ai-chatbot/shared/office');

/** More than this is for Excel itself. */
const ROWS_MAX = 20_000;
const COLS_MAX = 100;
const ROW_HEIGHT = 28;
/** Rows drawn above and below what is on screen. */
const SPARE = 10;
const HEAD =
  'bg-surface text-muted-foreground border-border sticky z-10 border-r border-b text-center text-xs font-normal';

/** Characters to pixels, with the space at the sides of a cell. */
const pixels = (chars: number) => Math.round(chars * 8 + 18);

/** As the file says, but wide enough for its numbers: half a number reads as another one. */
function columnWidths(sheet: Sheet): number[] {
  const longest: number[] = [];
  for (const { cells } of sheet.rows) {
    for (const { col, value, text } of cells) {
      if (typeof value === 'number') longest[col] = Math.max(longest[col] ?? 0, text.length);
    }
  }
  return Array.from({ length: sheet.colCount }, (_, col) =>
    Math.min(420, Math.max(48, pixels(sheet.widths.get(col) ?? 9), pixels(longest[col] ?? 0))),
  );
}

function Grid({ sheet, columnName }: { sheet: Sheet; columnName: Office['columnName'] }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  useEffect(() => {
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() =>
      setView((v) => ({ ...v, height: box.clientHeight || v.height })),
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, [box]);

  const byRow = useMemo(() => new Map(sheet.rows.map((r) => [r.row, r.cells])), [sheet]);
  const widths = useMemo(() => columnWidths(sheet), [sheet]);
  const cols = widths.map((_, col) => col);
  const from = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - SPARE);
  const to = Math.min(sheet.rowCount, Math.ceil((view.top + view.height) / ROW_HEIGHT) + SPARE);

  return (
    <div
      ref={setBox}
      tabIndex={0}
      onScroll={(e) => {
        const top = e.currentTarget.scrollTop;
        setView((v) => ({ ...v, top }));
      }}
      className="bg-background focus-visible:outline-ring min-h-0 flex-1 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <table
        aria-rowcount={sheet.rowCount + 1}
        className="table-fixed border-separate border-spacing-0 text-sm"
        style={{ width: 52 + widths.reduce((sum, w) => sum + w, 0) }}
      >
        <colgroup>
          <col style={{ width: 52 }} />
          {widths.map((width, col) => (
            <col key={col} style={{ width }} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={1} style={{ height: ROW_HEIGHT }}>
            <td className={cn(HEAD, 'top-0 left-0 z-20')} />
            {cols.map((col) => (
              <th key={col} scope="col" className={cn(HEAD, 'top-0')}>
                {columnName(col)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {from > 0 && <tr aria-hidden="true" style={{ height: from * ROW_HEIGHT }} />}
          {Array.from({ length: to - from }, (_, i) => {
            const row = from + i;
            const cells = new Map(byRow.get(row)?.map((c) => [c.col, c]));
            let covered = 0;
            return (
              <tr key={row} aria-rowindex={row + 2} style={{ height: ROW_HEIGHT }}>
                <th scope="row" className={cn(HEAD, 'left-0')}>
                  {row + 1}
                </th>
                {cols.map((col) => {
                  // Long text goes on over the empty cells after it, as in Excel.
                  if (col < covered) return null;
                  const cell = cells.get(col);
                  let span = 1;
                  if (typeof cell?.value === 'string') {
                    let room = widths[col]!;
                    while (
                      pixels(cell.text.length) > room &&
                      col + span < widths.length &&
                      !cells.has(col + span)
                    ) {
                      room += widths[col + span++]!;
                    }
                  }
                  covered = col + span;
                  return (
                    <td
                      key={col}
                      colSpan={span}
                      title={cell && (cell.formula ? `${cell.text}\n=${cell.formula}` : cell.text)}
                      className={cn(
                        'border-border truncate border-r border-b px-2',
                        cell?.bold && 'font-semibold',
                        typeof cell?.value === 'number' && 'text-right tabular-nums',
                      )}
                    >
                      {cell?.text}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {to < sheet.rowCount && (
            <tr aria-hidden="true" style={{ height: (sheet.rowCount - to) * ROW_HEIGHT }} />
          )}
        </tbody>
      </table>
    </div>
  );
}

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
      <div
        role="group"
        aria-label={t('sheets')}
        className="flex shrink-0 gap-1 overflow-x-auto border-b px-1 py-1"
      >
        {opened.book.sheets.map(({ name, hidden }, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={i === at}
            onClick={() => setAt(i)}
            className="hover:bg-accent aria-pressed:bg-primary-tint aria-pressed:text-primary focus-visible:outline-ring h-11 shrink-0 rounded-sm px-3 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2"
          >
            {hidden ? t('sheetHidden', { name }) : name}
          </button>
        ))}
      </div>
      {!sheet || sheet.rows.length === 0 ? (
        <p className="text-muted-foreground p-4 text-sm">{t('sheetEmpty')}</p>
      ) : (
        <Grid key={at} sheet={sheet} columnName={opened.office.columnName} />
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
