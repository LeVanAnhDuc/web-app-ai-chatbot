'use client';

import { PlusIcon } from 'lucide-react';
import type { Sheet, SheetInfo } from '@ai-chatbot/shared/office';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/libs/utils';

const ROW_HEIGHT = 28;
/** Rows drawn above and below what is on screen. */
const SPARE = 10;
/** Empty rows and columns to write in, after the last one. */
const SPARE_ROWS = 20;
const SPARE_COLS = 2;
const COLS_MIN = 8;
const HEAD_WIDTH = 52;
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

export interface Place {
  row: number;
  col: number;
}

/**
 * The cells of a sheet; only the rows on screen are drawn. With `edit` a cell can be chosen,
 * and there are empty ones to write in below and beside the others.
 */
export function CellGrid({
  sheet,
  columnName,
  edit,
}: {
  sheet: Sheet;
  columnName(col: number): string;
  edit?: {
    at: Place;
    /** What is being typed into the chosen cell, or null. */
    draft: string | null;
    onSelect(at: Place): void;
  };
}) {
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
  const isEditing = edit !== undefined;
  const widths = useMemo(() => {
    const own = columnWidths(sheet);
    const count = isEditing ? Math.max(own.length + SPARE_COLS, COLS_MIN) : own.length;
    return Array.from(
      { length: count },
      (_, col) => own[col] ?? pixels(sheet.widths.get(col) ?? 9),
    );
  }, [sheet, isEditing]);
  const rowCount = isEditing ? sheet.rowCount + SPARE_ROWS : sheet.rowCount;
  const { row: atRow, col: atCol } = edit?.at ?? {};
  useEffect(() => {
    if (!box || atRow === undefined || atCol === undefined) return;
    // Below the letters and beside the numbers, which stay in place.
    const top = atRow * ROW_HEIGHT;
    const left = widths.slice(0, atCol).reduce((sum, w) => sum + w, 0);
    const height = box.clientHeight - 2 * ROW_HEIGHT;
    const width = box.clientWidth - HEAD_WIDTH - widths[atCol]!;
    const isRight = left > box.scrollLeft + width && width >= 0;
    box.scrollTo({
      top: top < box.scrollTop ? top : Math.max(box.scrollTop, top - height),
      left: isRight ? left - width : Math.min(box.scrollLeft, left),
    });
  }, [box, widths, atRow, atCol]);
  const cols = widths.map((_, col) => col);
  const from = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - SPARE);
  const to = Math.min(rowCount, Math.ceil((view.top + view.height) / ROW_HEIGHT) + SPARE);

  return (
    <div
      ref={setBox}
      // While editing the box for the chosen cell has the focus.
      tabIndex={isEditing ? -1 : 0}
      onScroll={(e) => {
        const top = e.currentTarget.scrollTop;
        setView((v) => ({ ...v, top }));
      }}
      className="bg-background focus-visible:outline-ring min-h-0 flex-1 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <table
        aria-rowcount={rowCount + 1}
        className="table-fixed border-separate border-spacing-0 text-sm"
        style={{ width: HEAD_WIDTH + widths.reduce((sum, w) => sum + w, 0) }}
      >
        <colgroup>
          <col style={{ width: HEAD_WIDTH }} />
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
                  if (!isEditing && typeof cell?.value === 'string') {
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
                  const isAt = row === atRow && col === atCol;
                  const typed = isAt ? edit?.draft : null;
                  return (
                    <td
                      key={col}
                      colSpan={span}
                      aria-selected={isEditing ? isAt : undefined}
                      // The box for the chosen cell keeps the focus.
                      onMouseDown={isEditing ? (e) => e.preventDefault() : undefined}
                      onClick={isEditing ? () => edit.onSelect({ row, col }) : undefined}
                      title={cell && (cell.formula ? `${cell.text}\n=${cell.formula}` : cell.text)}
                      className={cn(
                        'border-border truncate border-r border-b px-2',
                        cell?.bold && 'font-semibold',
                        typeof cell?.value === 'number' &&
                          typed == null &&
                          'text-right tabular-nums',
                        isEditing && 'cursor-cell',
                        isAt && 'outline-ring outline-2 -outline-offset-2',
                      )}
                    >
                      {typed ?? (cell?.unknown ? '…' : cell?.text)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {to < rowCount && (
            <tr aria-hidden="true" style={{ height: (rowCount - to) * ROW_HEIGHT }} />
          )}
        </tbody>
      </table>
    </div>
  );
}

const TAB =
  'hover:bg-accent aria-pressed:bg-primary-tint aria-pressed:text-primary focus-visible:outline-ring h-11 shrink-0 rounded-sm px-3 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2';

/** The names of the sheets, to go from one to the other. */
export function SheetTabs({
  sheets,
  at,
  onSelect,
  onAdd,
}: {
  sheets: SheetInfo[];
  at: number;
  onSelect(at: number): void;
  onAdd?(): void;
}) {
  const t = useTranslations('files');
  return (
    <div
      role="group"
      aria-label={t('sheets')}
      className="flex shrink-0 gap-1 overflow-x-auto border-b px-1 py-1"
    >
      {sheets.map(({ name, hidden }, i) => (
        <button
          key={i}
          type="button"
          aria-pressed={i === at}
          onClick={() => onSelect(i)}
          className={TAB}
        >
          {hidden ? t('sheetHidden', { name }) : name}
        </button>
      ))}
      {onAdd && (
        <button
          type="button"
          aria-label={t('edit.sheetAdd')}
          title={t('edit.sheetAdd')}
          onClick={onAdd}
          className={cn(TAB, 'flex items-center')}
        >
          <PlusIcon aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  );
}
