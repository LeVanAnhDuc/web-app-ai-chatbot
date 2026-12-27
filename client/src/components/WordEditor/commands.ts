import {
  baseKeymap,
  chainCommands,
  joinTextblockBackward,
  splitBlockAs,
  toggleMark,
} from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import type { Node, ResolvedPos } from 'prosemirror-model';
import { TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import type { ListMark } from '@ai-chatbot/shared/office';

const DEPTH_MAX = 8;

/** Changes the attributes of every paragraph that is selected. */
const changeParagraphs =
  (change: (attrs: Node['attrs']) => Partial<Node['attrs']> | null): Command =>
  ({ selection, doc, tr }, dispatch) => {
    let changed = false;
    doc.nodesBetween(selection.from, selection.to, (node, pos) => {
      if (node.type.name !== 'paragraph') return;
      const attrs = change(node.attrs);
      if (!attrs) return;
      changed = true;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
    });
    if (changed) dispatch?.(tr);
    return changed;
  };

export const setHeading = (heading: number) => changeParagraphs(() => ({ heading }));

/** Puts paragraphs in a list of the kind, or takes them out when all are in one. */
export const toggleList =
  (ordered: boolean): Command =>
  (state, dispatch) => {
    const off = listAt(state)?.ordered === ordered;
    return changeParagraphs(({ list }) => ({
      list: off
        ? null
        : ({ ordered, depth: (list as ListMark | null)?.depth ?? 0, label: '' } satisfies ListMark),
    }))(state, dispatch);
  };

export const indent = (by: 1 | -1) =>
  changeParagraphs(({ list }) => {
    if (!list) return null;
    const depth = (list as ListMark).depth + by;
    return depth < 0 || depth > DEPTH_MAX ? null : { list: { ...(list as ListMark), depth } };
  });

const paragraphAt = ({ selection: { $from } }: EditorState): Node | null =>
  $from.parent.type.name === 'paragraph' ? $from.parent : null;

export const headingAt = (state: EditorState): number =>
  (paragraphAt(state)?.attrs.heading as number | undefined) ?? 0;
export const listAt = (state: EditorState): ListMark | null =>
  (paragraphAt(state)?.attrs.list as ListMark | null | undefined) ?? null;

const atStart = ({ selection }: EditorState) =>
  selection instanceof TextSelection && selection.empty && selection.$from.parentOffset === 0;
const leaveList: Command = (state, dispatch) =>
  atStart(state) && listAt(state)
    ? changeParagraphs(() => ({ list: null }))(state, dispatch)
    : false;
const leaveEmptyItem: Command = (state, dispatch) =>
  paragraphAt(state)?.content.size === 0 ? leaveList(state, dispatch) : false;

/** The next paragraph looks like this one; after a heading comes plain text. */
const split = splitBlockAs((node, atEnd) => {
  if (node.type.name !== 'paragraph') return null;
  const isHeadingEnd = atEnd && node.attrs.heading > 0;
  return {
    type: node.type,
    attrs: isHeadingEnd ? { id: null, heading: 0, list: null } : node.attrs,
  };
});

const newLine: Command = ({ tr }, dispatch) => {
  dispatch?.(tr.insertText('\n').scrollIntoView());
  return true;
};

/** Where the selection is in a table; `row` and `cell` count from 0. */
interface Place {
  table: Node;
  /** Before the table. */
  at: number;
  row: number;
  cell: number;
}

function placeOf($pos: ResolvedPos): Place | null {
  for (let depth = $pos.depth; depth > 1; depth--) {
    if ($pos.node(depth).type.name !== 'cell') continue;
    return {
      table: $pos.node(depth - 2),
      at: $pos.before(depth - 2),
      row: $pos.index(depth - 2),
      cell: $pos.index(depth - 1),
    };
  }
  return null;
}

/** `plain`: every row has the same cells, so columns can be added and removed. */
export function tableAt({ selection }: EditorState): (Place & { plain: boolean }) | null {
  const place = placeOf(selection.$from);
  if (!place) return null;
  const { table } = place;
  let plain = true;
  table.forEach((row) => {
    if (row.childCount !== table.child(0).childCount) plain = false;
    row.forEach((cell) => {
      if (cell.attrs.span > 1 || cell.attrs.joined) plain = false;
    });
  });
  return { ...place, plain };
}

/** Puts the cursor into a cell. */
function goTo(tr: Transaction, at: number, row: number, cell: number): Transaction {
  const table = tr.doc.nodeAt(at)!;
  const line = table.child(Math.min(row, table.childCount - 1));
  let pos = at + 2;
  for (let i = 0; i < Math.min(row, table.childCount - 1); i++) pos += table.child(i).nodeSize;
  for (let i = 0; i < Math.min(cell, line.childCount - 1); i++) pos += line.child(i).nodeSize;
  return tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1))).scrollIntoView();
}

const emptyCell = (cell: Node) =>
  cell.type.create({ ...cell.attrs, joined: false }, cell.type.schema.nodes.paragraph!.create());

const changeTable =
  (
    rowsOf: (place: Place) => Node[],
    to: (place: Place) => [number, number],
    needsPlain = false,
  ): Command =>
  (state, dispatch) => {
    const place = tableAt(state);
    if (!place || (needsPlain && !place.plain)) return false;
    const { table, at } = place;
    const rows = rowsOf(place).filter((row) => row.childCount > 0);
    const tr = state.tr;
    if (rows.length === 0) {
      // A document, and a cell, has something in it.
      const isAlone = state.doc.resolve(at).parent.childCount === 1;
      const paragraph = state.schema.nodes.paragraph!.create();
      if (isAlone) tr.replaceWith(at, at + table.nodeSize, paragraph);
      else tr.delete(at, at + table.nodeSize);
      dispatch?.(
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)))),
      );
      return true;
    }
    tr.replaceWith(at, at + table.nodeSize, table.type.create(table.attrs, rows));
    dispatch?.(goTo(tr, at, ...to(place)));
    return true;
  };

const childrenOf = (node: Node) => Array.from({ length: node.childCount }, (_, i) => node.child(i));

export const addRow = (by: 0 | 1) =>
  changeTable(
    ({ table, row }) => {
      const like = table.child(row);
      const fresh = like.type.create(like.attrs, childrenOf(like).map(emptyCell));
      return childrenOf(table).toSpliced(row + by, 0, fresh);
    },
    ({ row, cell }) => [row + by, cell],
  );
export const deleteRow = changeTable(
  ({ table, row }) => childrenOf(table).toSpliced(row, 1),
  ({ row, cell }) => [row, cell],
);
export const addColumn = (by: 0 | 1) =>
  changeTable(
    ({ table, cell }) =>
      childrenOf(table).map((line) =>
        line.type.create(
          line.attrs,
          childrenOf(line).toSpliced(cell + by, 0, emptyCell(line.child(cell))),
        ),
      ),
    ({ row, cell }) => [row, cell + by],
    true,
  );
export const deleteColumn = changeTable(
  ({ table, cell }) =>
    childrenOf(table).map((line) =>
      line.type.create(line.attrs, childrenOf(line).toSpliced(cell, 1)),
    ),
  ({ row, cell }) => [row, cell],
  true,
);
export const deleteTable = changeTable(
  () => [],
  () => [0, 0],
);

/** A table after the block the cursor is in, not inside another one. */
export const insertTable: Command = (state, dispatch) => {
  if (tableAt(state)) return false;
  const { schema, selection } = state;
  const { paragraph, cell, row, table } = schema.nodes;
  const lineOf = () =>
    row!.create(
      null,
      Array.from({ length: 3 }, () => cell!.create(null, paragraph!.create())),
    );
  const after = selection.$to.after(1);
  const nodes = [table!.create(null, [lineOf(), lineOf(), lineOf()])];
  // Something to write in after it.
  if (after === state.doc.content.size) nodes.push(paragraph!.create());
  dispatch?.(goTo(state.tr.insert(after, nodes), after, 0, 0));
  return true;
};

const toCell =
  (by: 1 | -1): Command =>
  (state, dispatch) => {
    const place = tableAt(state);
    if (!place) return false;
    const { table, at } = place;
    let { row, cell } = place;
    cell += by;
    if (cell < 0) {
      row--;
      cell = row < 0 ? 0 : table.child(row).childCount - 1;
    } else if (cell >= table.child(row).childCount) {
      row++;
      cell = 0;
    }
    // Past the last cell Tab leaves the editor, as anywhere else.
    if (row < 0 || row >= table.childCount) return false;
    dispatch?.(goTo(state.tr, at, row, cell));
    return true;
  };

export const KEYS: Record<string, Command> = {
  ...baseKeymap,
  Enter: chainCommands(leaveEmptyItem, split),
  'Shift-Enter': newLine,
  Backspace: chainCommands(leaveList, joinTextblockBackward, baseKeymap.Backspace!),
  Tab: chainCommands(indent(1), toCell(1)),
  'Shift-Tab': chainCommands(indent(-1), toCell(-1)),
  'Mod-z': undo,
  'Mod-y': redo,
  'Mod-Shift-z': redo,
  'Mod-b': (state, dispatch) => toggleMark(state.schema.marks.bold!)(state, dispatch),
  'Mod-i': (state, dispatch) => toggleMark(state.schema.marks.italic!)(state, dispatch),
};
