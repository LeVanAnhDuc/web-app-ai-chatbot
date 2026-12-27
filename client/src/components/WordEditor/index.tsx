'use client';

import {
  BoldIcon,
  ChevronDownIcon,
  IndentDecreaseIcon,
  IndentIncreaseIcon,
  ItalicIcon,
  ListIcon,
  ListOrderedIcon,
  RedoIcon,
  TableIcon,
  UndoIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toggleMark } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { MarkType, Node } from 'prosemirror-model';
import { EditorState, Plugin, type Command } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  listLabels,
  readWord,
  unpack,
  pack,
  writeWord,
  type ListMark,
  type Parts,
} from '@ai-chatbot/shared/office';
import { EditorBar, EditorButton, EditorGap } from '@/components/EditorBar';
import { LoadState } from '@/components/LoadState';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { EditorHandle } from '@/libs/officeEditor';
import {
  addColumn,
  addRow,
  deleteColumn,
  deleteRow,
  deleteTable,
  headingAt,
  indent,
  insertTable,
  KEYS,
  listAt,
  setHeading,
  tableAt,
  toggleList,
} from './commands';
import { toBlocks, toDoc, wordSchema } from './document';
import './editor.css';

/** Writes the bullet or number of each list paragraph beside it, as Word will count them. */
function listPlugin(parts: Parts): Plugin<DecorationSet> {
  const labelsOf = listLabels(parts);
  const draw = (doc: Node) => {
    const found: { pos: number; node: Node }[] = [];
    doc.descendants((node, pos) => {
      if (node.type.name === 'paragraph') found.push({ pos, node });
    });
    const lists = found.map(({ node }) => node.attrs.list as ListMark | null);
    const labels = labelsOf(lists);
    return DecorationSet.create(
      doc,
      found.flatMap(({ pos, node }, i) =>
        lists[i]
          ? [
              Decoration.node(pos, pos + node.nodeSize, {
                'data-label': labels[i] ?? '',
                style: `--depth: ${lists[i].depth}`,
              }),
            ]
          : [],
      ),
    );
  };
  return new Plugin<DecorationSet>({
    state: {
      init: (_, { doc }) => draw(doc),
      apply: (tr, old) => (tr.docChanged ? draw(tr.doc) : old),
    },
    props: {
      decorations(state) {
        return this.getState(state);
      },
    },
  });
}

function hasMark({ selection, storedMarks, doc }: EditorState, type: MarkType): boolean {
  if (selection.empty) return !!type.isInSet(storedMarks ?? selection.$from.marks());
  return doc.rangeHasMark(selection.from, selection.to, type);
}

/** Changes the text of a Word file. What it cannot show stays in the file (ADR-0033). */
export default function WordEditor({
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
  const box = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<{ view: EditorView; parts: Parts } | null>(null);
  const [state, setState] = useState<EditorState | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Those of the first render: the editor is made once.
  const [names] = useState(() => ({
    image: t('object.image'),
    break: t('object.break'),
    other: t('object.other'),
    text: tFiles('document'),
  }));
  const dirty = useRef(onDirty);
  useEffect(() => {
    dirty.current = onDirty;
  }, [onDirty]);

  useEffect(() => {
    let gone = false;
    let view: EditorView | undefined;
    async function open() {
      const parts = unpack(new Uint8Array(await blob.arrayBuffer()));
      const doc = toDoc(wordSchema(crypto.randomUUID(), names), readWord(parts));
      if (gone) return;
      const made = new EditorView(box.current, {
        state: EditorState.create({ doc, plugins: [history(), keymap(KEYS), listPlugin(parts)] }),
        attributes: { 'aria-label': names.text, 'aria-multiline': 'true', role: 'textbox' },
        dispatchTransaction(tr) {
          const next = made.state.apply(tr);
          made.updateState(next);
          setState(next);
          if (tr.docChanged) dirty.current(!next.doc.eq(doc));
        },
      });
      view = made;
      setEditor({ view: made, parts });
      setState(made.state);
      made.focus();
    }
    open().catch(() => {
      if (!gone) setFailed(true);
    });
    return () => {
      gone = true;
      view?.destroy();
    };
  }, [blob, names, attempt]);

  useImperativeHandle(handle, () => ({
    save() {
      const { view, parts } = editor!;
      const written = writeWord(parts, toBlocks(view.state.doc));
      return { bytes: pack(written.parts), losses: written.losses };
    },
  }));

  const run = (command: Command) => () => {
    if (!editor) return;
    const { view } = editor;
    command(view.state, view.dispatch, view);
    view.focus();
  };
  const can = (command: Command) => state !== null && command(state);
  const marks = state?.schema.marks;
  const heading = state ? headingAt(state) : 0;
  const list = state && listAt(state);
  const table = state && tableAt(state);
  const styleName = (level: number) =>
    level === 0 ? t('plain') : t('heading', { level: String(level) });
  const tableTools: [string, Command][] = [
    ['rowAbove', addRow(0)],
    ['rowBelow', addRow(1)],
    ['rowDelete', deleteRow],
    ['colBefore', addColumn(0)],
    ['colAfter', addColumn(1)],
    ['colDelete', deleteColumn],
    ['tableDelete', deleteTable],
  ];
  // Focus goes back to the text and not to the button of the menu.
  const toText = (e: Event) => {
    e.preventDefault();
    editor?.view.focus();
  };

  return (
    <>
      {state && marks && (
        <EditorBar label={t('tools')}>
          <EditorButton label={t('undo')} disabled={!can(undo)} onClick={run(undo)}>
            <UndoIcon aria-hidden="true" />
          </EditorButton>
          <EditorButton label={t('redo')} disabled={!can(redo)} onClick={run(redo)}>
            <RedoIcon aria-hidden="true" />
          </EditorButton>
          <EditorGap />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <EditorButton
                label={t('style', { name: styleName(heading) })}
                onMouseDown={undefined}
              >
                {styleName(heading)}
                <ChevronDownIcon aria-hidden="true" />
              </EditorButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" onCloseAutoFocus={toText}>
              {[0, 1, 2, 3, 4].map((level) => (
                <DropdownMenuItem key={level} onSelect={run(setHeading(level))}>
                  {styleName(level)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <EditorButton
            label={t('bold')}
            pressed={hasMark(state, marks.bold!)}
            onClick={run(toggleMark(marks.bold!))}
          >
            <BoldIcon aria-hidden="true" />
          </EditorButton>
          <EditorButton
            label={t('italic')}
            pressed={hasMark(state, marks.italic!)}
            onClick={run(toggleMark(marks.italic!))}
          >
            <ItalicIcon aria-hidden="true" />
          </EditorButton>
          <EditorGap />
          <EditorButton
            label={t('bullets')}
            pressed={list?.ordered === false}
            onClick={run(toggleList(false))}
          >
            <ListIcon aria-hidden="true" />
          </EditorButton>
          <EditorButton
            label={t('numbers')}
            pressed={list?.ordered === true}
            onClick={run(toggleList(true))}
          >
            <ListOrderedIcon aria-hidden="true" />
          </EditorButton>
          <EditorButton label={t('outdent')} disabled={!can(indent(-1))} onClick={run(indent(-1))}>
            <IndentDecreaseIcon aria-hidden="true" />
          </EditorButton>
          <EditorButton label={t('indent')} disabled={!can(indent(1))} onClick={run(indent(1))}>
            <IndentIncreaseIcon aria-hidden="true" />
          </EditorButton>
          <EditorGap />
          {table ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <EditorButton label={t('table')} onMouseDown={undefined}>
                  <TableIcon aria-hidden="true" />
                  <ChevronDownIcon aria-hidden="true" />
                </EditorButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onCloseAutoFocus={toText}>
                {tableTools.map(([name, command]) => (
                  <DropdownMenuItem
                    key={name}
                    disabled={!can(command)}
                    variant={name === 'tableDelete' ? 'destructive' : 'default'}
                    onSelect={run(command)}
                  >
                    {t(name)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <EditorButton label={t('tableInsert')} onClick={run(insertTable)}>
              <TableIcon aria-hidden="true" />
            </EditorButton>
          )}
        </EditorBar>
      )}
      {!state && (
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
      )}
      <div ref={box} className="word-editor bg-background min-h-0 flex-1 overflow-auto" />
    </>
  );
}
