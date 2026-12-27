import type { Document, Element } from '@xmldom/xmldom';
import { attr, child, children, isOn, OfficeError, xmlPart, type Parts } from './package';

/** A piece of text that looks the same all through. */
export interface Run {
  text: string;
  bold?: true;
  italic?: true;
  /** Not text, such as a picture; `text` is empty. */
  object?: 'image' | 'break' | 'other';
  /** Of an object: which one of the file it is. */
  id?: number;
}

export interface ListMark {
  ordered: boolean;
  depth: number;
  /** What Word writes before it: a bullet, or a number such as "2.1.". */
  label: string;
  /** Which list of the file it is in; a new one has none. */
  id?: string;
  /** Of a new one: the number that was written before it. */
  start?: number;
}

// The `id` of a block, row or cell says which one of the file it was; new ones have none.
// Those of one file go up in reading order.

export interface Paragraph {
  type: 'paragraph';
  id?: number;
  /** 0 for plain text, 1 to 6 for a heading. */
  heading: number;
  list: ListMark | null;
  runs: Run[];
}

export interface TableCell {
  id?: number;
  /** Columns it takes, when it is more than one. */
  span?: number;
  /** It is the lower part of the cell above it. */
  joined?: true;
  blocks: Block[];
}

export interface TableRow {
  id?: number;
  cells: TableCell[];
}

export interface Table {
  type: 'table';
  id?: number;
  rows: TableRow[];
}

export type Block = Paragraph | Table;

export const WORD_MAIN = 'word/document.xml';

const BULLET = '•';

export interface Style {
  heading: number;
  numPr: { id: string | null; level: string | null } | null;
  bold: boolean;
  italic: boolean;
}

const headingOf = (level: string | null) => {
  const n = Number(level);
  return level !== null && n >= 0 && n < 9 ? Math.min(6, n + 1) : 0;
};

export function numPrOf(props: Element | undefined) {
  const numPr = child(props, 'numPr');
  return numPr
    ? { id: attr(child(numPr, 'numId'), 'val'), level: attr(child(numPr, 'ilvl'), 'val') }
    : null;
}

/** What the styles of the file say, with what they take from the one they are based on. */
export function readStyles(doc: Document | null): (id: string | null) => Style {
  const elements = new Map(
    children(doc?.documentElement, 'style').map((el) => [attr(el, 'styleId'), el]),
  );
  const known = new Map<string | null, Style>();
  const none: Style = { heading: 0, numPr: null, bold: false, italic: false };

  return function styleOf(id: string | null, from = 0): Style {
    const seen = known.get(id);
    if (seen) return seen;
    const el = elements.get(id);
    // A style that is based on itself, by a detour.
    if (!el || from > 20) return none;
    const base = attr(child(el, 'basedOn'), 'val');
    const parent =
      base === null ? none : (styleOf as (id: string, from: number) => Style)(base, from + 1);
    const props = child(el, 'pPr');
    const name = attr(child(el, 'name'), 'val')?.toLowerCase() ?? '';
    const named = /^heading ([1-9])$/.exec(name)?.[1];
    const outline = attr(child(props, 'outlineLvl'), 'val');
    const numPr = numPrOf(props);
    const isParagraph = attr(el, 'type') !== 'character';
    const style: Style = {
      heading:
        name === 'title'
          ? 1
          : named
            ? headingOf(String(Number(named) - 1))
            : outline !== null
              ? headingOf(outline)
              : parent.heading,
      numPr: numPr ? { ...numPr, id: numPr.id ?? parent.numPr?.id ?? null } : parent.numPr,
      // Of a paragraph's style it is part of the look, not what the writer marked.
      bold: isParagraph ? false : (isOn(child(el, 'rPr'), 'b') ?? parent.bold),
      italic: isParagraph ? false : (isOn(child(el, 'rPr'), 'i') ?? parent.italic),
    };
    known.set(id, style);
    return style;
  } as (id: string | null) => Style;
}

const letters = (n: number) => {
  let out = '';
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    out = String.fromCharCode(97 + ((rest - 1) % 26)) + out;
  }
  return out;
};

const ROMAN: [number, string][] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];
const roman = (n: number) => {
  let out = '';
  let rest = Math.min(n, 5_000);
  for (const [value, sign] of ROMAN) for (; rest >= value; rest -= value) out += sign;
  return out;
};

function numberAs(format: string | null, n: number): string {
  switch (format) {
    case 'lowerLetter':
      return letters(n);
    case 'upperLetter':
      return letters(n).toUpperCase();
    case 'lowerRoman':
      return roman(n);
    case 'upperRoman':
      return roman(n).toUpperCase();
    default:
      return String(n);
  }
}

/** Counts the numbered paragraphs, as Word writes only which list they belong to. */
function numbering(doc: Document | null) {
  const root = doc?.documentElement;
  const abstracts = new Map(
    children(root, 'abstractNum').map((el) => [
      attr(el, 'abstractNumId'),
      children(el, 'lvl').map((lvl) => ({
        format: attr(child(lvl, 'numFmt'), 'val'),
        text: attr(child(lvl, 'lvlText'), 'val') ?? '',
        start: Number(attr(child(lvl, 'start'), 'val') ?? 1) || 0,
      })),
    ]),
  );
  const lists = new Map(
    children(root, 'num').map((el) => [
      attr(el, 'numId'),
      {
        kind: attr(child(el, 'abstractNumId'), 'val'),
        /** Levels that start anew with this list. */
        starts: children(el, 'lvlOverride').flatMap((level) => {
          const start = attr(child(level, 'startOverride'), 'val');
          return start === null
            ? []
            : [{ depth: Number(attr(level, 'ilvl')), start: Number(start) }];
        }),
      },
    ]),
  );
  const begun = new Set<string>();
  // Lists of one kind go on counting together.
  const counts = new Map<string, number[]>();

  return (numPr: Style['numPr']): ListMark | null => {
    // "0" takes the list of the style away.
    if (!numPr?.id || numPr.id === '0') return null;
    const depth = Math.min(8, Math.max(0, Number(numPr.level ?? 0) || 0));
    const list = lists.get(numPr.id);
    const kind = list?.kind ?? null;
    const levels = abstracts.get(kind);
    const level = levels?.[depth];
    if (!level || level.format === 'bullet')
      return { ordered: false, depth, label: BULLET, id: numPr.id };
    if (level.format === 'none') return null;
    const count = counts.get(kind!) ?? [];
    if (!begun.has(numPr.id)) {
      begun.add(numPr.id);
      for (const { depth: at, start } of list?.starts ?? []) if (at >= 0) count[at] = start - 1;
    }
    count[depth] = (count[depth] ?? level.start - 1) + 1;
    count.length = depth + 1;
    counts.set(kind!, count);
    const label = level.text.replace(/%([1-9])/g, (_, digit: string) => {
      const at = Number(digit) - 1;
      return numberAs(levels[at]?.format ?? null, count[at] ?? levels[at]?.start ?? 1);
    });
    return { ordered: true, depth, label, id: numPr.id };
  };
}

/**
 * The labels of the paragraphs of a document in order, null for those in no list: as Word
 * will count them after a change.
 */
export function listLabels(parts: Parts): (lists: (ListMark | null)[]) => (string | null)[] {
  const doc = xmlPart(parts, 'word/numbering.xml');
  return (lists) => {
    const count = numbering(doc);
    let fresh: number[] = [];
    return lists.map((list) => {
      if (!list) {
        fresh = [];
        return null;
      }
      const { id, ordered, depth } = list;
      if (id !== undefined) return count({ id, level: String(depth) })?.label ?? null;
      if (!ordered) return BULLET;
      fresh.length = depth + 1;
      fresh[depth] = (fresh[depth] ?? 0) + 1;
      return `${fresh[depth]}.`;
    });
  };
}

/** Inline elements that only hold others. What was deleted while tracking changes is left out. */
const HOLDERS = new Set([
  'hyperlink',
  'ins',
  'smartTag',
  'sdt',
  'sdtContent',
  'fldSimple',
  'moveTo',
]);
const OBJECTS: Record<string, Run['object']> = {
  drawing: 'image',
  pict: 'image',
  object: 'other',
  AlternateContent: 'other',
  footnoteReference: 'other',
  endnoteReference: 'other',
  sym: 'other',
};

/** A piece of a run: its text, or the element of an object. */
export interface Segment {
  text: string;
  bold: boolean;
  italic: boolean;
  object?: Run['object'];
  element?: Element;
  run: Element;
  link: Element | null;
}

/** What the paragraph `el` holds, piece by piece. */
export function segmentsOf(el: Element, styleOf: (id: string | null) => Style): Segment[] {
  const found: Segment[] = [];

  function readRun(run: Element, link: Element | null) {
    const props = child(run, 'rPr');
    if (isOn(props, 'vanish')) return;
    const style = styleOf(attr(child(props, 'rStyle'), 'val'));
    const look = {
      bold: isOn(props, 'b') ?? style.bold,
      italic: isOn(props, 'i') ?? style.italic,
      run,
      link,
    };
    for (const element of children(run)) {
      const name = element.localName!;
      if (name === 't') found.push({ ...look, text: element.textContent ?? '' });
      else if (name === 'tab') found.push({ ...look, text: '\t' });
      else if (name === 'cr' || name === 'br') {
        const type = attr(element, 'type');
        if (type === 'page' || type === 'column') {
          found.push({ ...look, text: '', object: 'break', element });
        } else found.push({ ...look, text: '\n' });
      } else if (name === 'noBreakHyphen') found.push({ ...look, text: '\u2011' });
      else if (Object.hasOwn(OBJECTS, name)) {
        found.push({ ...look, text: '', object: OBJECTS[name], element });
      }
    }
  }

  function readInline(parent: Element, link: Element | null) {
    for (const element of children(parent)) {
      const name = element.localName!;
      if (name === 'r') readRun(element, link);
      else if (HOLDERS.has(name)) readInline(element, name === 'hyperlink' ? element : link);
      else if (name === 'oMath' || name === 'oMathPara') {
        const run = element;
        found.push({ text: '', bold: false, italic: false, object: 'other', element, run, link });
      }
    }
  }
  readInline(el, null);
  return found;
}

/** Where a part of what was read lies in the file. */
export interface Source {
  element: Element;
  /** The body or the cell a block is in. */
  parent?: Element;
  block?: Block;
}

export interface WordFile {
  blocks: Block[];
  body: Element;
  sources: Map<number, Source>;
  objects: Map<number, Segment>;
  styleOf: (id: string | null) => Style;
}

export function wordBody(doc: Document | null): Element {
  const body = child(doc?.documentElement, 'body');
  if (!body) throw new OfficeError('no document');
  return body;
}

export function openWord(parts: Parts, doc = xmlPart(parts, WORD_MAIN)): WordFile {
  const body = wordBody(doc);
  const styleOf = readStyles(xmlPart(parts, 'word/styles.xml'));
  const listOf = numbering(xmlPart(parts, 'word/numbering.xml'));
  const sources = new Map<number, Source>();
  const objects = new Map<number, Segment>();
  let last = 0;

  function readParagraph(element: Element): Paragraph {
    const props = child(element, 'pPr');
    const style = styleOf(attr(child(props, 'pStyle'), 'val'));
    const own = numPrOf(props);
    const outline = attr(child(props, 'outlineLvl'), 'val');
    const runs: Run[] = [];
    for (const segment of segmentsOf(element, styleOf)) {
      const { text, object } = segment;
      const before = runs.at(-1);
      const bold = segment.bold || undefined;
      const italic = segment.italic || undefined;
      if (object) {
        const id = ++last;
        objects.set(id, segment);
        runs.push({ text: '', object, id });
      } else if (before && !before.object && before.bold === bold && before.italic === italic) {
        before.text += text;
      } else if (text) runs.push({ text, ...(bold && { bold }), ...(italic && { italic }) });
    }
    return {
      type: 'paragraph',
      heading: outline === null ? style.heading : headingOf(outline),
      list: listOf(own ? { ...own, id: own.id ?? style.numPr?.id ?? null } : style.numPr),
      runs,
    };
  }

  function readTable(element: Element): Table {
    return {
      type: 'table',
      rows: children(element, 'tr').map((tr) => {
        const id = ++last;
        sources.set(id, { element: tr });
        return {
          id,
          cells: children(tr, 'tc').map((tc): TableCell => {
            const cellId = ++last;
            sources.set(cellId, { element: tc });
            const props = child(tc, 'tcPr');
            const span = Number(attr(child(props, 'gridSpan'), 'val') ?? 1);
            const merge = child(props, 'vMerge');
            return {
              id: cellId,
              ...(span > 1 && { span }),
              ...(merge && attr(merge, 'val') !== 'restart' && { joined: true as const }),
              blocks: readBlocks(tc, tc),
            };
          }),
        };
      }),
    };
  }

  function readBlocks(from: Element, parent: Element): Block[] {
    return children(from, 'p', 'tbl', 'sdt').flatMap((element): Block[] => {
      if (element.localName === 'sdt') {
        return readBlocks(child(element, 'sdtContent') ?? element, parent);
      }
      const id = ++last;
      const block = {
        ...(element.localName === 'p' ? readParagraph(element) : readTable(element)),
        id,
      };
      sources.set(id, { element, parent, block });
      return [block];
    });
  }
  const blocks = readBlocks(body, body);
  return { blocks, body, sources, objects, styleOf };
}

/** What is written in a Word file, in order. Not its headers, footers and notes. */
export const readWord = (parts: Parts): Block[] => openWord(parts).blocks;

export const SIGNS = { image: '[image]', break: '[page break]', other: '[object]' };

function runsText(runs: Run[]): string {
  return runs
    .map(({ text, bold, italic, object }) => {
      if (object) return SIGNS[object];
      const mark = (bold ? '**' : '') + (italic ? '*' : '');
      const [, before, inner, after] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
      return mark && inner
        ? `${before}${mark}${inner}${[...mark].reverse().join('')}${after}`
        : text;
    })
    .join('');
}

const cellText = ({ blocks }: TableCell) =>
  blocksText(blocks)
    .replace(/\s*\n\s*/g, ' / ')
    .replaceAll('|', '\\|')
    .trim();

function blocksText(blocks: Block[]): string {
  let out = '';
  let inList = false;
  for (const block of blocks) {
    if (block.type === 'table') {
      const rows = block.rows.map((row) => `| ${row.cells.map(cellText).join(' | ')} |`);
      const rule = `|${' --- |'.repeat(block.rows[0]?.cells.length ?? 1)}`;
      out += `\n${[rows[0] ?? '', rule, ...rows.slice(1)].join('\n')}\n`;
      inList = false;
      continue;
    }
    const { heading, list, runs } = block;
    // In a heading everything stands out already.
    const text = (heading ? runs.map((r) => r.text).join('') : runsText(runs)).trim();
    if (!text) continue;
    const label = list ? `${list.ordered ? list.label : '-'} ` : '';
    const line = heading
      ? `${'#'.repeat(heading)} ${label && list!.ordered ? label : ''}${text}`
      : `${'  '.repeat(list?.depth ?? 0)}${label}${text}`;
    const isItem = list !== null && !heading;
    out += `${isItem && inList ? '' : '\n'}${line}\n`;
    inList = isItem;
  }
  return out.trim();
}

/** A Word file as Markdown, for an AI. */
export const wordText = (parts: Parts): string => blocksText(readWord(parts));

/**
 * The blocks of a Word file from number `from` on, each with its number, for an AI that
 * changes them. Numbers start at 1; empty paragraphs have one too.
 */
export function wordOutline(parts: Parts, from: number, maxChars: number): string {
  const blocks = readWord(parts);
  let out = '';
  for (let i = Math.max(1, from); i <= blocks.length; i++) {
    const next = `[${i}] ${blocksText([blocks[i - 1]!]) || '(empty)'}\n`;
    if (out && out.length + next.length > maxChars) {
      return `${out}[blocks ${i} to ${blocks.length} are not shown: read on from ${i}]`;
    }
    out += next;
  }
  return out || `[there are ${blocks.length} blocks]`;
}
