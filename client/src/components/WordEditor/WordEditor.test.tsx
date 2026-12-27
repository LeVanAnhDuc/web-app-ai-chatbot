import { readFileSync } from 'node:fs';
import path from 'node:path';
import { history } from 'prosemirror-history';
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import {
  parseMarkdown,
  readWord,
  unpack,
  wordOutline,
  writeWord,
  type Block,
} from '@ai-chatbot/shared/office';
import {
  addColumn,
  addRow,
  deleteColumn,
  deleteRow,
  deleteTable,
  insertTable,
  KEYS,
  setHeading,
  tableAt,
  toggleList,
} from './commands';
import { toBlocks, toDoc, wordSchema } from './document';

const schema = wordSchema('test', { image: '[image]', break: '[break]', other: '[other]' });
const open = (blocks: Block[], text?: string) => {
  const doc = toDoc(schema, blocks);
  const state = EditorState.create({ doc, plugins: [history()] });
  if (!text) return state;
  let at = 0;
  doc.descendants((node, pos) => {
    if (node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text) + text.length;
  });
  return state.apply(state.tr.setSelection(TextSelection.create(doc, at)));
};
const after = (state: EditorState, ...commands: Command[]) => {
  let now = state;
  for (const command of commands) {
    expect(command(now, (tr) => (now = now.apply(tr)))).toBe(true);
  }
  return now;
};
const shown = ({ doc }: EditorState) =>
  toBlocks(doc).map((block) =>
    block.type === 'table'
      ? block.rows.map((row) =>
          row.cells
            .map((cell) =>
              cell.blocks
                .flatMap((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text) : []))
                .join('/'),
            )
            .join('|'),
        )
      : `${'#'.repeat(block.heading)}${block.list ? (block.list.ordered ? '1.' : '-') : ''}${block.runs.map((r) => r.text).join('')}`,
  );

describe('the document of the Word editor', () => {
  it('gives a real file back as it was', () => {
    const file = path.resolve(process.cwd(), '../shared/src/office/fixtures/contract.docx');
    const parts = unpack(new Uint8Array(readFileSync(file)));
    const blocks = toBlocks(toDoc(schema, readWord(parts)));
    expect(blocks).toEqual(readWord(parts));
    const written = writeWord(parts, blocks);
    expect(written.losses).toEqual([]);
    expect(wordOutline(written.parts, 1, 40_000)).toBe(wordOutline(parts, 1, 40_000));
  });
});

describe('the keys and tools of the Word editor', () => {
  const list = () => parseMarkdown('# Tiêu đề\n- một\n- hai');

  it('goes on after a heading with text and after an item with an item', () => {
    expect(shown(after(open(list(), 'Tiêu đề'), KEYS.Enter!))).toEqual([
      '#Tiêu đề',
      '',
      '-một',
      '-hai',
    ]);
    const item = after(open(list(), 'hai'), KEYS.Enter!);
    expect(shown(item).at(-1)).toBe('-');
    // Enter in an empty item ends the list.
    expect(shown(after(item, KEYS.Enter!)).at(-1)).toBe('');
  });

  it('makes headings and lists', () => {
    const state = after(open(list(), 'hai'), toggleList(true));
    expect(shown(state).at(-1)).toBe('1.hai');
    expect(shown(after(state, toggleList(true), setHeading(2))).at(-1)).toBe('##hai');
    const deeper = after(open(list(), 'hai'), KEYS.Tab!);
    expect(toBlocks(deeper.doc).at(-1)).toMatchObject({ list: { depth: 1 } });
  });

  it('changes tables', () => {
    const table = () => parseMarkdown('| a | b |\n|---|---|\n| c | d |');
    expect(shown(after(open(table(), 'a'), addRow(1)))).toEqual([['a|b', '|', 'c|d']]);
    expect(shown(after(open(table(), 'a'), addColumn(0)))).toEqual([['|a|b', '|c|d']]);
    expect(shown(after(open(table(), 'd'), deleteRow))).toEqual([['a|b']]);
    expect(shown(after(open(table(), 'd'), deleteColumn))).toEqual([['a', 'c']]);
    expect(shown(after(open(table(), 'd'), deleteRow, deleteRow))).toEqual(['']);
    expect(shown(after(open(table(), 'd'), deleteTable))).toEqual(['']);
    const next = after(open(table(), 'b'), KEYS.Tab!);
    expect(tableAt(next)).toMatchObject({ row: 1, cell: 0 });
    // Out of the last cell Tab leaves the editor.
    expect(KEYS.Tab!(open(table(), 'd'))).toBe(false);
  });

  it('leaves the columns of a table with joined cells alone', () => {
    const [table] = parseMarkdown('| a | b |\n|---|---|\n| c | d |');
    if (table!.type !== 'table') throw new Error();
    table!.rows[0]!.cells = [{ ...table!.rows[0]!.cells[0]!, span: 2 }];
    expect(addColumn(1)(open([table!], 'a'))).toBe(false);
    expect(shown(after(open([table!], 'a'), addRow(0)))).toEqual([['', 'a', 'c|d']]);
  });

  it('inserts a table with room to write after it', () => {
    expect(shown(after(open(list(), 'hai'), insertTable)).slice(-2)).toEqual([
      ['||', '||', '||'],
      '',
    ]);
  });
});
