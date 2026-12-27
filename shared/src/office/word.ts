import type { Document, Element } from '@xmldom/xmldom';
import { attr, child, children, isOn, OfficeError, xmlPart, type Parts } from './package';

/** A piece of text that looks the same all through. */
export interface Run {
  text: string;
  bold?: true;
  italic?: true;
  /** Not text, such as a picture; `text` is empty. */
  object?: 'image' | 'other';
}

export interface Paragraph {
  type: 'paragraph';
  /** 0 for plain text, 1 to 6 for a heading. */
  heading: number;
  /** What Word writes before it: a bullet, or a number such as "2.1.". */
  list: { ordered: boolean; depth: number; label: string } | null;
  runs: Run[];
}

export interface Table {
  type: 'table';
  rows: Block[][][];
}

export type Block = Paragraph | Table;

export const WORD_MAIN = 'word/document.xml';

const BULLET = '•';

interface Style {
  heading: number;
  numPr: { id: string | null; level: string | null } | null;
  bold: boolean;
  italic: boolean;
}

const headingOf = (level: string | null) => {
  const n = Number(level);
  return level !== null && n >= 0 && n < 9 ? Math.min(6, n + 1) : 0;
};

function numPrOf(props: Element | undefined) {
  const numPr = child(props, 'numPr');
  return numPr
    ? { id: attr(child(numPr, 'numId'), 'val'), level: attr(child(numPr, 'ilvl'), 'val') }
    : null;
}

/** What the styles of the file say, with what they take from the one they are based on. */
function readStyles(doc: Document | null): (id: string | null) => Style {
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
    children(root, 'num').map((el) => [attr(el, 'numId'), attr(child(el, 'abstractNumId'), 'val')]),
  );
  // Lists of one kind go on counting together.
  const counts = new Map<string, number[]>();

  return (numPr: Style['numPr']): Paragraph['list'] => {
    // "0" takes the list of the style away.
    if (!numPr?.id || numPr.id === '0') return null;
    const depth = Math.min(8, Math.max(0, Number(numPr.level ?? 0) || 0));
    const kind = lists.get(numPr.id) ?? null;
    const levels = abstracts.get(kind);
    const level = levels?.[depth];
    if (!level || level.format === 'bullet') return { ordered: false, depth, label: BULLET };
    if (level.format === 'none') return null;
    const count = counts.get(kind!) ?? [];
    count[depth] = (count[depth] ?? level.start - 1) + 1;
    count.length = depth + 1;
    counts.set(kind!, count);
    const label = level.text.replace(/%([1-9])/g, (_, digit: string) => {
      const at = Number(digit) - 1;
      return numberAs(levels[at]?.format ?? null, count[at] ?? levels[at]?.start ?? 1);
    });
    return { ordered: true, depth, label };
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
const BREAKS = new Set(['br', 'cr']);

export interface WordReader {
  /** The blocks of a body or of a table's cell, with the element each comes from. */
  blocks(parent: Element): { block: Block; element: Element }[];
}

export function wordReader(parts: Parts): WordReader {
  const styleOf = readStyles(xmlPart(parts, 'word/styles.xml'));
  const listOf = numbering(xmlPart(parts, 'word/numbering.xml'));

  function readRun(run: Element, into: Run[]) {
    const props = child(run, 'rPr');
    const style = styleOf(attr(child(props, 'rStyle'), 'val'));
    const look = {
      ...((isOn(props, 'b') ?? style.bold) && { bold: true as const }),
      ...((isOn(props, 'i') ?? style.italic) && { italic: true as const }),
    };
    if (isOn(props, 'vanish')) return;
    const add = (text: string) => {
      const last = into.at(-1);
      if (last && !last.object && last.bold === look.bold && last.italic === look.italic) {
        last.text += text;
      } else into.push({ text, ...look });
    };
    for (const el of children(run)) {
      const name = el.localName!;
      if (name === 't') add(el.textContent ?? '');
      else if (name === 'tab') add('\t');
      else if (BREAKS.has(name)) add('\n');
      else if (name === 'noBreakHyphen') add('-');
      else if (name === 'drawing' || name === 'pict') into.push({ text: '', object: 'image' });
      else if (name === 'object' || name === 'AlternateContent')
        into.push({ text: '', object: 'other' });
    }
  }

  function readInline(parent: Element, into: Run[]) {
    for (const el of children(parent)) {
      const name = el.localName!;
      if (name === 'r') readRun(el, into);
      else if (HOLDERS.has(name)) readInline(el, into);
      else if (name === 'oMath' || name === 'oMathPara') into.push({ text: '', object: 'other' });
    }
  }

  function readParagraph(el: Element): Paragraph {
    const props = child(el, 'pPr');
    const style = styleOf(attr(child(props, 'pStyle'), 'val'));
    const own = numPrOf(props);
    const outline = attr(child(props, 'outlineLvl'), 'val');
    const runs: Run[] = [];
    readInline(el, runs);
    return {
      type: 'paragraph',
      heading: outline === null ? style.heading : headingOf(outline),
      list: listOf(own ? { ...own, id: own.id ?? style.numPr?.id ?? null } : style.numPr),
      runs,
    };
  }

  function blocks(parent: Element): { block: Block; element: Element }[] {
    return children(parent).flatMap((element) => {
      switch (element.localName) {
        case 'p':
          return [{ block: readParagraph(element), element }];
        case 'tbl':
          return [
            {
              element,
              block: {
                type: 'table' as const,
                rows: children(element, 'tr').map((row) =>
                  children(row, 'tc').map((cell) => blocks(cell).map(({ block }) => block)),
                ),
              },
            },
          ];
        case 'sdt':
          return blocks(child(element, 'sdtContent') ?? element);
        default:
          return [];
      }
    });
  }
  return { blocks };
}

export function wordBody(doc: Document | null): Element {
  const body = child(doc?.documentElement, 'body');
  if (!body) throw new OfficeError('no document');
  return body;
}

/** What is written in a Word file, in order. Not its headers, footers and notes. */
export function readWord(parts: Parts): Block[] {
  const body = wordBody(xmlPart(parts, WORD_MAIN));
  return wordReader(parts)
    .blocks(body)
    .map(({ block }) => block);
}

function runsText(runs: Run[]): string {
  return runs
    .map(({ text, bold, italic, object }) => {
      if (object) return object === 'image' ? '[image]' : '[object]';
      const mark = (bold ? '**' : '') + (italic ? '*' : '');
      const [, before, inner, after] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
      return mark && inner
        ? `${before}${mark}${inner}${[...mark].reverse().join('')}${after}`
        : text;
    })
    .join('');
}

const cellText = (cell: Block[]) =>
  blocksText(cell)
    .replace(/\s*\n\s*/g, ' / ')
    .replaceAll('|', '\\|')
    .trim();

function blocksText(blocks: Block[]): string {
  let out = '';
  let inList = false;
  for (const block of blocks) {
    if (block.type === 'table') {
      const rows = block.rows.map((row) => `| ${row.map(cellText).join(' | ')} |`);
      const rule = `|${' --- |'.repeat(block.rows[0]?.length ?? 1)}`;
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
