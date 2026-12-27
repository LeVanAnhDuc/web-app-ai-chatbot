import { Schema, type Mark, type Node } from 'prosemirror-model';
import type { Block, ListMark, Paragraph, Run, TableCell } from '@ai-chatbot/shared/office';

const idOf = (dom: HTMLElement, token: string) =>
  dom.dataset.doc === token && dom.dataset.id ? Number(dom.dataset.id) : null;

const listOf = (dom: HTMLElement, token: string): ListMark | null => {
  if (dom.dataset.doc === token) {
    return dom.dataset.list ? (JSON.parse(dom.dataset.list) as ListMark) : null;
  }
  const lists: Element[] = [];
  for (let el = dom.parentElement?.closest('ol, ul'); el;) {
    lists.push(el);
    el = el.parentElement?.closest('ol, ul');
  }
  if (lists.length === 0) return null;
  return { ordered: lists[0]!.tagName === 'OL', depth: Math.min(8, lists.length - 1), label: '' };
};

/**
 * The document of the editor: blocks as `readWord` gives them, each with its `id`. What is
 * pasted keeps an `id` only when it comes from this very editor (`token`): in another file the
 * number means something else.
 */
export function wordSchema(token: string, objectNames: Record<NonNullable<Run['object']>, string>) {
  const own = (attrs: Record<string, unknown>) => ({
    ...(attrs.id === null ? {} : { 'data-id': String(attrs.id) }),
    'data-doc': token,
  });
  return new Schema({
    nodes: {
      doc: { content: 'block+' },
      paragraph: {
        content: 'inline*',
        group: 'block',
        whitespace: 'pre',
        attrs: { id: { default: null }, heading: { default: 0 }, list: { default: null } },
        parseDOM: [
          ...[1, 2, 3, 4, 5, 6].map((heading) => ({
            tag: `h${heading}`,
            getAttrs: (dom: HTMLElement) => ({
              id: idOf(dom, token),
              heading,
              list: listOf(dom, token),
            }),
          })),
          ...['li', 'p'].map((tag) => ({
            tag,
            getAttrs: (dom: HTMLElement) => ({ id: idOf(dom, token), list: listOf(dom, token) }),
          })),
        ],
        toDOM: ({ attrs }) => [
          attrs.heading > 0 ? `h${attrs.heading}` : 'p',
          { ...own(attrs), ...(attrs.list && { 'data-list': JSON.stringify(attrs.list) }) },
          0,
        ],
      },
      table: {
        content: 'row+',
        group: 'block',
        isolating: true,
        attrs: { id: { default: null } },
        parseDOM: [{ tag: 'table', getAttrs: (dom) => ({ id: idOf(dom, token) }) }],
        toDOM: ({ attrs }) => ['table', own(attrs), ['tbody', 0]],
      },
      row: {
        content: 'cell+',
        attrs: { id: { default: null } },
        parseDOM: [{ tag: 'tr', getAttrs: (dom) => ({ id: idOf(dom, token) }) }],
        toDOM: ({ attrs }) => ['tr', own(attrs), 0],
      },
      cell: {
        content: 'block+',
        isolating: true,
        attrs: { id: { default: null }, span: { default: 1 }, joined: { default: false } },
        parseDOM: ['td', 'th'].map((tag) => ({
          tag,
          getAttrs: (dom: HTMLElement) => {
            const id = idOf(dom, token);
            // Joined cells of other places are pasted as single ones.
            return id === null
              ? {}
              : {
                  id,
                  span: Number(dom.getAttribute('colspan') ?? 1),
                  joined: 'joined' in dom.dataset,
                };
          },
        })),
        toDOM: ({ attrs }) => [
          'td',
          {
            ...own(attrs),
            ...(attrs.span > 1 && { colspan: String(attrs.span) }),
            ...(attrs.joined && { 'data-joined': '' }),
          },
          0,
        ],
      },
      text: { group: 'inline' },
      object: {
        group: 'inline',
        inline: true,
        atom: true,
        attrs: { id: {}, kind: {} },
        parseDOM: [
          {
            tag: 'span[data-object]',
            getAttrs: (dom) => {
              const id = idOf(dom, token);
              return id === null ? false : { id, kind: dom.dataset.object };
            },
          },
        ],
        toDOM: ({ attrs }) => [
          'span',
          { ...own(attrs), 'data-object': attrs.kind },
          objectNames[attrs.kind as NonNullable<Run['object']>],
        ],
      },
    },
    marks: {
      bold: {
        parseDOM: [{ tag: 'strong' }, { tag: 'b' }, { style: 'font-weight=bold' }],
        toDOM: () => ['strong', 0],
      },
      italic: {
        parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }],
        toDOM: () => ['em', 0],
      },
    },
  });
}

/** The blocks of a file as a document. */
export function toDoc(schema: Schema, blocks: Block[]): Node {
  const node = (name: string) => schema.nodes[name]!;
  const runOf = (run: Run): Node => {
    if (run.object) return node('object').create({ id: run.id, kind: run.object });
    const marks: Mark[] = [];
    if (run.bold) marks.push(schema.marks.bold!.create());
    if (run.italic) marks.push(schema.marks.italic!.create());
    return schema.text(run.text, marks);
  };
  const cellOf = ({ id, span = 1, joined, blocks }: TableCell) =>
    node('cell').create({ id: id ?? null, span, joined: joined === true }, nodesOf(blocks));
  const nodesOf = (list: Block[]): Node[] =>
    list.length === 0
      ? [node('paragraph').create()]
      : list.map((block) => {
          const { id = null } = block;
          return block.type === 'paragraph'
            ? node('paragraph').create(
                { id, heading: block.heading, list: block.list },
                block.runs.filter((run) => run.object ?? run.text).map(runOf),
              )
            : node('table').create(
                { id },
                block.rows.map((row) =>
                  node('row').create({ id: row.id ?? null }, row.cells.map(cellOf)),
                ),
              );
        });
  return node('doc').create(null, nodesOf(blocks));
}

const idIn = ({ attrs }: Node) => (attrs.id === null ? {} : { id: attrs.id as number });
const childrenOf = (node: Node) => Array.from({ length: node.childCount }, (_, i) => node.child(i));

/** A document as blocks again, for `writeWord`. */
export function toBlocks(node: Node): Block[] {
  return childrenOf(node).map((block): Block => {
    if (block.type.name === 'table') {
      return {
        type: 'table',
        ...idIn(block),
        rows: childrenOf(block).map((row) => ({
          ...idIn(row),
          cells: childrenOf(row).map((cell) => ({
            ...idIn(cell),
            ...(cell.attrs.span > 1 && { span: cell.attrs.span as number }),
            ...(cell.attrs.joined && { joined: true as const }),
            blocks: toBlocks(cell),
          })),
        })),
      };
    }
    return {
      type: 'paragraph',
      ...idIn(block),
      heading: block.attrs.heading as number,
      list: block.attrs.list as Paragraph['list'],
      runs: childrenOf(block).map((child): Run => {
        if (child.type.name === 'object') {
          return {
            text: '',
            object: child.attrs.kind as Run['object'],
            id: child.attrs.id as number,
          };
        }
        const has = (name: string) => child.marks.some((mark) => mark.type.name === name);
        return {
          text: child.text ?? '',
          ...(has('bold') && { bold: true as const }),
          ...(has('italic') && { italic: true as const }),
        };
      }),
    };
  });
}
