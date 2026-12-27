'use client';

import { ChevronDownIcon, RedoIcon, UndoIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import { toast } from 'sonner';
import {
  columnName,
  EditError,
  ExcelBook,
  pack,
  unpack,
  type ExcelOp,
  type Parts,
} from '@ai-chatbot/shared/office';
import { CellGrid, SheetTabs, type Place } from '@/components/CellGrid';
import { EditorBar, EditorButton, EditorGap } from '@/components/EditorBar';
import { LoadState } from '@/components/LoadState';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { EditorHandle } from '@/libs/officeEditor';

const VIEW = { rows: 20_000, cols: 100 };
const START: Place = { row: 0, col: 0 };

/** A workbook with changes; `undone` are those taken back, the newest last. */
interface Work {
  parts: Parts;
  book: ExcelBook;
  ops: ExcelOp[];
  undone: ExcelOp[];
}

function replay(parts: Parts, ops: ExcelOp[]): ExcelBook {
  const book = new ExcelBook(parts);
  if (ops.length > 0) book.apply(ops);
  return book;
}

/** Changes the cells of an Excel file. What it cannot show stays in the file (ADR-0033). */
export default function SheetEditor({
  blob,
  onDirty,
  handle,
}: {
  blob: Blob;
  onDirty(dirty: boolean): void;
  handle: Ref<EditorHandle>;
}) {
  const t = useTranslations('files.edit');
  const tFiles = useTranslations('files');
  const [work, setWork] = useState<Work | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sheetAt, setSheetAt] = useState(0);
  const [at, setAt] = useState(START);
  /** What is being typed; null until the content of the cell is touched. */
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let gone = false;
    async function open() {
      const parts = unpack(new Uint8Array(await blob.arrayBuffer()));
      const book = replay(parts, []);
      if (gone) return;
      setWork({ parts, book, ops: [], undone: [] });
      const first = book.infos.findIndex((sheet) => !sheet.hidden);
      setSheetAt(Math.max(0, first));
    }
    open().catch(() => {
      if (!gone) setFailed(true);
    });
    return () => {
      gone = true;
    };
  }, [blob, attempt]);

  // What is typed next takes the place of what the cell holds, as in Excel.
  useEffect(() => {
    if (document.activeElement === input.current) input.current?.select();
  }, [at, sheetAt]);

  const name = work?.book.infos[sheetAt]?.name ?? '';
  const sheet = useMemo(() => work?.book.view(name, VIEW), [work, name]);

  function keep(next: Work) {
    setWork(next);
    onDirty(next.ops.length > 0);
  }

  function explain(error: unknown) {
    const problem = error instanceof EditError ? error.problem : undefined;
    toast.error(t(`problem.${problem ?? 'other'}`));
  }

  /** False when it cannot be done, which the user is told. */
  function change(op: ExcelOp): boolean {
    const { parts, book, ops } = work!;
    try {
      book.apply([op]);
    } catch (error) {
      explain(error);
      // It may have got halfway.
      setWork({ ...work!, book: replay(parts, ops) });
      return false;
    }
    keep({ parts, book, ops: [...ops, op], undone: [] });
    return true;
  }

  /** Puts what was typed into the cell. */
  function commit(): boolean {
    if (draft === null) return true;
    const { row, col } = at;
    const same = draft === work!.book.input(name, row, col);
    const value = work!.book.typed(name, row, col, draft);
    if (!same && !change({ op: 'set', sheet: name, row, col, value })) return false;
    setDraft(null);
    return true;
  }

  function select(to: Place) {
    if (!commit()) return;
    setAt({
      row: Math.max(0, to.row),
      col: Math.min(VIEW.cols - 1, Math.max(0, to.col)),
    });
    input.current?.focus();
  }

  useImperativeHandle(handle, () => ({
    save() {
      const { parts, ops } = work!;
      const pending: ExcelOp[] =
        draft === null
          ? []
          : [
              {
                op: 'set',
                sheet: name,
                ...at,
                value: work!.book.typed(name, at.row, at.col, draft),
              },
            ];
      try {
        // What is still being typed counts too.
        const book = replay(parts, [...ops, ...pending]);
        return { bytes: pack(book.save()), losses: [...book.losses] };
      } catch (error) {
        explain(error);
        return null;
      }
    },
  }));

  if (!work || !sheet) {
    return (
      <div className="px-3">
        <LoadState
          failed={failed}
          message={tFiles('openFailed')}
          onRetry={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }

  const { parts, book, ops, undone } = work;
  function go(back: boolean) {
    setDraft(null);
    const op = back ? ops.at(-1) : undone.at(-1);
    if (!op) return;
    const now = back ? ops.slice(0, -1) : [...ops, op];
    const next = replay(parts, now);
    keep({
      parts,
      book: next,
      ops: now,
      undone: back ? [...undone, op] : undone.slice(0, -1),
    });
    const shown = op.op === 'addSheet' ? op.name : op.sheet;
    const index = next.infos.findIndex((info) => info.name === shown);
    setSheetAt(index < 0 ? 0 : index);
    if (op.op === 'set') setAt({ row: op.row, col: op.col });
    input.current?.focus();
  }

  const shift = (axis: 'row' | 'col', by: number, count: 1 | -1) => () => {
    if (commit()) {
      change({ op: 'shift', sheet: name, shift: { axis, at: at[axis] + by, count } });
    }
  };
  function addSheet() {
    if (!commit()) return;
    let n = book.infos.length;
    const names = new Set(book.infos.map((info) => info.name.toLowerCase()));
    let fresh: string;
    do fresh = t('sheetName', { number: String(++n) });
    while (names.has(fresh.toLowerCase()));
    if (change({ op: 'addSheet', name: fresh })) {
      setSheetAt(book.infos.length - 1);
      setAt(START);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    const { row, col } = at;
    const box = e.currentTarget;
    const isMod = e.ctrlKey || e.metaKey;
    const steps: Record<string, Place> = {
      Enter: { row: row + (e.shiftKey ? -1 : 1), col },
      ArrowDown: { row: row + 1, col },
      ArrowUp: { row: row - 1, col },
      // Out of the sheet at its edge, as anywhere else.
      ...(e.shiftKey ? col > 0 && { Tab: { row, col: col - 1 } } : { Tab: { row, col: col + 1 } }),
      // In a text that is being changed they move the cursor.
      ...(draft === null && {
        ArrowLeft: { row, col: col - 1 },
        ArrowRight: { row, col: col + 1 },
      }),
    };
    if (isMod && e.key.toLowerCase() === 'z' && draft === null) {
      e.preventDefault();
      go(!e.shiftKey);
    } else if (isMod && e.key.toLowerCase() === 'y' && draft === null) {
      e.preventDefault();
      go(false);
    } else if (e.key === 'Escape' && draft !== null) {
      // Only the cell is given up, not the window.
      e.preventDefault();
      e.stopPropagation();
      setDraft(null);
      onDirty(work!.ops.length > 0);
    } else if (e.key === 'Delete' && draft === null) {
      e.preventDefault();
      change({ op: 'set', sheet: name, row, col, value: null });
    } else if (e.key === 'F2') {
      e.preventDefault();
      setDraft(box.value);
      box.setSelectionRange(box.value.length, box.value.length);
    } else if (e.key === 'Enter' && e.altKey) {
      // A line break in the cell, as in Excel.
      e.preventDefault();
      box.setRangeText('\n', box.selectionStart, box.selectionEnd, 'end');
      setDraft(box.value);
      onDirty(true);
    } else if (Object.hasOwn(steps, e.key) && !isMod && !e.altKey) {
      e.preventDefault();
      select(steps[e.key]!);
    }
  }

  const place = `${columnName(at.col)}${at.row + 1}`;
  const menus = [
    {
      label: t('rows'),
      items: [
        [t('rowAbove'), shift('row', 0, 1)],
        [t('rowBelow'), shift('row', 1, 1)],
        [t('rowDeleteOf', { row: String(at.row + 1) }), shift('row', 0, -1)],
      ] as const,
    },
    {
      label: t('cols'),
      items: [
        [t('colBefore'), shift('col', 0, 1)],
        [t('colAfter'), shift('col', 1, 1)],
        [t('colDeleteOf', { col: columnName(at.col) }), shift('col', 0, -1)],
      ] as const,
    },
  ];
  const info = book.infos[sheetAt];
  const content = draft ?? book.input(name, at.row, at.col);
  return (
    <>
      <EditorBar label={t('tools')}>
        <EditorButton label={t('undo')} disabled={ops.length === 0} onClick={() => go(true)}>
          <UndoIcon aria-hidden="true" />
        </EditorButton>
        <EditorButton label={t('redo')} disabled={undone.length === 0} onClick={() => go(false)}>
          <RedoIcon aria-hidden="true" />
        </EditorButton>
        <EditorGap />
        {menus.map(({ label, items }) => (
          <DropdownMenu key={label}>
            <DropdownMenuTrigger asChild>
              <EditorButton label={label} onMouseDown={undefined}>
                {label}
                <ChevronDownIcon aria-hidden="true" />
              </EditorButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                input.current?.focus();
              }}
            >
              {items.map(([text, onSelect], i) => (
                <DropdownMenuItem
                  key={text}
                  variant={i === 2 ? 'destructive' : 'default'}
                  onSelect={onSelect}
                >
                  {text}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
      </EditorBar>
      <div className="flex shrink-0 items-center gap-2 border-b py-1">
        <span className="text-muted-foreground w-14 shrink-0 text-center text-sm tabular-nums">
          {place}
        </span>
        <textarea
          ref={input}
          autoFocus
          rows={Math.min(4, content.split('\n').length)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label={t('cell', { place })}
          value={content}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setDraft(e.currentTarget.value);
            onDirty(true);
          }}
          onKeyDown={onKeyDown}
          className="focus-visible:outline-ring min-h-11 min-w-0 flex-1 resize-none rounded-sm bg-transparent px-2 py-2.5 text-base focus-visible:outline-2 focus-visible:-outline-offset-2 min-[700px]:text-sm"
        />
      </div>
      <CellGrid
        key={name}
        sheet={sheet}
        columnName={columnName}
        edit={{ at, draft, onSelect: select }}
      />
      <SheetTabs
        sheets={book.infos}
        at={sheetAt}
        onSelect={(index) => {
          if (!commit()) return;
          setSheetAt(index);
          setAt(START);
        }}
        onAdd={addSheet}
      />
      {info?.drawings && (
        <p className="text-muted-foreground shrink-0 px-3 py-1 text-xs">{t('drawingsKept')}</p>
      )}
    </>
  );
}
