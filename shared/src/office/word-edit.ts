import { strToU8 } from 'fflate';
import { EditError, type Parts } from './package';
import {
  SIGNS,
  type Block,
  type ListMark,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
} from './word';

/** One change an AI makes to a Word file. Block numbers are those of `wordOutline`. */
export interface WordEdit {
  action: 'replace' | 'insert_after' | 'delete';
  block: number;
  /** Markdown; not of `delete`. */
  text?: string;
}

const MARKS = /(\*\*\*|\*\*|\*)(?=\S)([^]*?\S)\1(?!\*)/;

function parseRuns(text: string, look: Pick<Run, 'bold' | 'italic'> = {}): Run[] {
  const found = MARKS.exec(text);
  if (!found) return text ? [{ text, ...look }] : [];
  const [all, mark, inner] = found;
  return [
    ...(found.index > 0 ? [{ text: text.slice(0, found.index), ...look }] : []),
    ...parseRuns(inner!, {
      ...look,
      ...(mark!.length > 1 && { bold: true as const }),
      ...(mark!.length !== 2 && { italic: true as const }),
    }),
    ...parseRuns(text.slice(found.index + all.length), look),
  ];
}

const paragraph = (text: string, heading = 0, list: ListMark | null = null): Paragraph => ({
  type: 'paragraph',
  heading,
  list,
  runs: parseRuns(text),
});

const CELL_BREAK = /\s*(?:<br\s*\/?>| \/ )\s*/;

const cellsOf = (line: string): TableCell[] =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => ({
      blocks: cell
        .trim()
        .replaceAll('\\|', '|')
        .split(CELL_BREAK)
        .map((text) => paragraph(text)),
    }));

/** The Markdown an AI writes, as blocks. Every line is a paragraph of its own. */
export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = [];
  let rows: string[] = [];
  const endTable = () => {
    if (rows.length === 0) return;
    const cells = rows.filter((row) => !/^\s*\|?[\s:|-]*-[\s:|-]*$/.test(row)).map(cellsOf);
    const width = Math.max(0, ...cells.map((row) => row.length));
    rows = [];
    if (width === 0) return;
    blocks.push({
      type: 'table',
      rows: cells.map((row) => ({
        cells: Array.from({ length: width }, (_, i) => row[i] ?? { blocks: [] }),
      })),
    });
  };
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      rows.push(line);
      continue;
    }
    endTable();
    const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    const item = /^(\s*)(?:([-*+•])|(\d{1,3})([.)]))\s+(.*)$/.exec(line);
    if (heading) {
      const block = paragraph('', heading[1]!.length);
      // All of a heading stands out already.
      const words = heading[2]!.replace(/(\*\*|\*)(\S|\S[^]*?\S)\1/g, '$2');
      blocks.push({ ...block, runs: words ? [{ text: words }] : [] });
    } else if (item) {
      const depth = Math.min(8, Math.floor(item[1]!.replaceAll('\t', '  ').length / 2));
      const list: ListMark = item[2]
        ? { ordered: false, depth, label: '•' }
        : { ordered: true, depth, label: `${item[3]}${item[4]}`, start: Number(item[3]) };
      blocks.push(paragraph(item[5]!, 0, list));
    } else if (line.trim()) blocks.push(paragraph(line.trim()));
  }
  endTable();
  return blocks;
}

const wordsOf = (runs: Run[]) => runs.map((run) => run.text).join('');
const TYPED_NUMBER = /^\s*\d{1,3}[.)]\s/;
/** Labels Markdown can write itself: without one the line is meant to be in no list. */
const isPlain = ({ ordered, label }: ListMark) => !ordered || /^\d{1,3}[.)]$/.test(label);

/** How long the label of a list is at the start of `text`, with whatever number; or 0. */
function labelLength(text: string, label: string): number {
  if (!label.trim()) return 0;
  const shape = label
    .trim()
    .replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
    .replace(/^[a-z](?=\\[.)]$)/i, '[a-z]')
    .replace(/\d+/g, '\\d+');
  return new RegExp(`^\\s*${shape}(?:\\s+|$)`, 'i').exec(text)?.[0].length ?? 0;
}

function withoutStart(runs: Run[], length: number): Run[] {
  let left = length;
  return runs.flatMap((run) => {
    const text = run.text.slice(left);
    left = Math.max(0, left - run.text.length);
    return text ? [{ ...run, text }] : [];
  });
}

/** Puts the pictures, notes and page breaks of `was` where `now` has their signs. */
function withObjects(was: Run[], now: Run[]): Run[] {
  const left = was.filter((run) => run.object);
  if (left.length === 0) return now;
  const kinds = Object.entries(SIGNS);
  const placed = now.flatMap((run) =>
    run.text.split(/(\[(?:image|object|page break)\])/).flatMap((text): Run[] => {
      const kind = kinds.find(([, sign]) => sign === text)?.[0];
      if (!kind) return text ? [{ ...run, text }] : [];
      const at = left.findIndex((object) => object.object === kind);
      return at < 0 ? [] : left.splice(at, 1);
    }),
  );
  // Those that are not mentioned: before or after all words their place is clear.
  const before: Run[] = [];
  const after: Run[] = [];
  for (const object of left) {
    const at = was.indexOf(object);
    if (!wordsOf(was.slice(at)).trim()) after.push(object);
    else if (!wordsOf(was.slice(0, at)).trim()) before.push(object);
    else {
      const sign = SIGNS[object.object!];
      throw new EditError(
        `there is ${sign} inside the text ${JSON.stringify(wordsOf(was).slice(0, 60))}: write ${sign} where it belongs in the new text`,
      );
    }
  }
  return [...before, ...placed, ...after];
}

/** The list and the words of `now`, a line that takes the place of `was`. */
function numbered(was: Paragraph, now: Paragraph): Pick<Paragraph, 'list' | 'runs'> {
  const { list, runs } = now;
  const old = was.list;
  if (!old) {
    // A number typed by hand stays one, or it would count from 1.
    return list?.ordered && TYPED_NUMBER.test(wordsOf(was.runs))
      ? { list: null, runs: [{ text: `${list.label} ` }, ...runs] }
      : { list, runs };
  }
  // The label is shown to the AI as part of the line, but Word writes it.
  const length = labelLength(wordsOf(runs), old.label);
  if (length > 0) return { list: old, runs: withoutStart(runs, length) };
  // The outline shows one line at a time, so its depth is not seen.
  if (list?.ordered === old.ordered) {
    return { list: { ...old, depth: list.depth || old.depth }, runs };
  }
  const isKept = !list && old.ordered && (was.heading > 0 || !isPlain(old));
  return { list: isKept ? old : list, runs };
}

/** A new line that begins with a label like those Word writes in this file is one of them. */
function joinNumbering(now: Block, blocks: Block[], at: number): Block {
  if (now.type !== 'paragraph' || now.list) return now;
  const others = [...blocks.slice(0, at).reverse(), ...blocks.slice(at)];
  for (const other of others) {
    if (other.type !== 'paragraph' || !other.list?.ordered || other.heading !== now.heading) {
      continue;
    }
    const length = labelLength(wordsOf(now.runs), other.list.label);
    if (length > 0) return { ...now, list: other.list, runs: withoutStart(now.runs, length) };
  }
  return now;
}

/** `now` in the place of `was`: what is alike keeps the look it had. */
function inPlaceOf(was: Block, now: Block): Block {
  if (was.type === 'paragraph' && now.type === 'paragraph') {
    // A cell with nothing but its automatic number.
    if (!wordsOf(now.runs).trim() && !wordsOf(was.runs).trim()) return was;
    const { list, runs } = numbered(was, now);
    return { ...now, id: was.id, list, runs: withObjects(was.runs, runs) };
  }
  if (was.type === 'table' && now.type === 'table') return tableInPlaceOf(was, now);
  return now;
}

function tableInPlaceOf(was: Table, now: Table): Table {
  if (was.rows.some((row) => row.cells.some((cell) => cell.span || cell.joined))) {
    const same =
      was.rows.length === now.rows.length &&
      was.rows.every((row, i) => row.cells.length === now.rows[i]!.cells.length);
    if (!same) throw new EditError('this table has joined cells: keep its rows and columns');
  }
  return {
    ...now,
    id: was.id,
    rows: now.rows.map((row, i) => {
      const old = was.rows[i];
      return {
        id: old?.id,
        cells: row.cells.map((cell, j) => {
          const before = old?.cells[j];
          return {
            ...before,
            blocks: cell.blocks.map((block, k) => {
              const inner = before?.blocks[k];
              return inner ? inPlaceOf(inner, block) : block;
            }),
          };
        }),
      };
    }),
  };
}

/** All changes at once: every number is that of the block before any of them. */
export function editWord(blocks: Block[], edits: WordEdit[]): Block[] {
  const after = new Map<number, Block[]>();
  const instead = new Map<number, Block[]>();
  for (const { action, block, text = '' } of edits) {
    const first = action === 'insert_after' ? 0 : 1;
    if (!Number.isInteger(block) || block < first || block > blocks.length) {
      throw new EditError(`there is no block ${block}: the file has ${blocks.length}`);
    }
    if (action !== 'insert_after' && instead.has(block)) {
      throw new EditError(`block ${block} is changed twice`);
    }
    if (action === 'delete') {
      instead.set(block, []);
      continue;
    }
    const written = parseMarkdown(text);
    if (written.length === 0) throw new EditError(`the text for block ${block} is empty`);
    if (action === 'insert_after') {
      after.set(block, [
        ...(after.get(block) ?? []),
        ...written.map((line) => joinNumbering(line, blocks, block)),
      ]);
    } else {
      const [head, ...rest] = written;
      instead.set(block, [
        inPlaceOf(blocks[block - 1]!, head!),
        ...rest.map((line) => joinNumbering(line, blocks, block)),
      ]);
    }
  }
  return [
    ...(after.get(0) ?? []),
    ...blocks.flatMap((block, i) => [
      ...(instead.get(i + 1) ?? [block]),
      ...(after.get(i + 1) ?? []),
    ]),
  ];
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

const heading = (level: number, size: number) =>
  `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${level === 1 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;

/** A Word file with nothing in it, A4, to write into. */
export const emptyWord = (): Parts =>
  Object.fromEntries(
    Object.entries({
      '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${MAIN}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${MAIN}.styles+xml"/></Types>`,
      '_rels/.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
      'word/_rels/document.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
      'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[36, 32, 28, 26, 26, 26].map((size, i) => heading(i + 1, size)).join('')}</w:styles>`,
      'word/document.xml': `<w:document ${W}><w:body><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    }).map(([path, xml]) => [path, strToU8(HEAD + xml)]),
  );
