import { strToU8 } from 'fflate';
import { XMLSerializer, type Document, type Element } from '@xmldom/xmldom';
import { attr, child, children, isOn, parseXml, partText, xmlPart, type Parts } from './package';
import {
  openWord,
  segmentsOf,
  WORD_MAIN,
  type Block,
  type TableCell,
  type ListMark,
  type Paragraph,
  type TableRow,
  type Run,
  type Segment,
  type Table,
  type WordFile,
} from './word';

/** What changing a paragraph takes away from it, besides its words. */
export type WordLoss = 'tracked' | 'comment' | 'field' | 'control' | 'hidden';

const LOSSES: Record<string, WordLoss> = {
  ins: 'tracked',
  del: 'tracked',
  moveFrom: 'tracked',
  moveTo: 'tracked',
  commentRangeStart: 'comment',
  commentReference: 'comment',
  fldChar: 'field',
  fldSimple: 'field',
  instrText: 'field',
  sdt: 'control',
  customXml: 'hidden',
};

const NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

/** The order Word wants these in, as far as we write them. */
const BEFORE_NUM = [
  'pStyle',
  'keepNext',
  'keepLines',
  'pageBreakBefore',
  'framePr',
  'widowControl',
];
const BEFORE_BOLD = ['rStyle', 'rFonts'];
const BEFORE_ITALIC = [...BEFORE_BOLD, 'b', 'bCs'];

function add(parent: Element, element: Element): Element {
  parent.appendChild(element);
  return element;
}

/** Word refuses a file with control characters; pasted text has line breaks of its own kind. */
const cleanText = (text: string) =>
  text
    .replace(/\r\n?|\v/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000c\u000e-\u001f\ufffe\uffff]/g, '');

const serialize = (doc: Document) => strToU8(new XMLSerializer().serializeToString(doc));

function putAfter(parent: Element, element: Element, names: string[]) {
  const after = names.length > 0 ? children(parent, ...names).at(-1) : undefined;
  parent.insertBefore(element, after ? after.nextSibling : parent.firstChild);
}

const drop = (element: Element | undefined | null) => element?.parentNode?.removeChild(element);

function make(doc: Document, name: string, attributes: Record<string, string> = {}): Element {
  const element = doc.createElementNS(NS, `w:${name}`);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttributeNS(NS, `w:${key}`, value);
  }
  return element;
}

const sameRun = (a: Run, b: Run) =>
  a.text === b.text && a.bold === b.bold && a.italic === b.italic && a.id === b.id;
const sameRuns = (a: Run[], b: Run[]) =>
  a.length === b.length && a.every((run, i) => sameRun(run, b[i]!));
const sameList = (a: ListMark | null, b: ListMark | null) =>
  a === b || (a !== null && b !== null && a.id === b.id && a.depth === b.depth);

/** One character of a paragraph, or an object. */
interface Char {
  char: string;
  bold: boolean;
  italic: boolean;
  /** Of an object. */
  id?: number;
  from?: Segment;
}

/** More words than this are compared at their ends only. */
const WORDS_MAX = 1_500;

/** For each of `now` the place of the same one in `old`, as a comparison of words finds it. */
function matches(
  now: Char[],
  old: Char[],
  same: (a: Char | undefined, b: Char | undefined) => boolean,
): (number | undefined)[] {
  const found: (number | undefined)[] = Array.from({ length: now.length });
  let head = 0;
  while (same(now[head], old[head])) found[head] = head++;
  let tail = 0;
  const most = Math.min(now.length, old.length) - head;
  while (tail < most && same(now[now.length - 1 - tail], old[old.length - 1 - tail])) {
    tail++;
    found[now.length - tail] = old.length - tail;
  }

  /** Starts of the words between both ends. */
  const wordsOf = (chars: Char[]) => {
    const starts: number[] = [];
    const isWord = (char: Char | undefined) =>
      char !== undefined && /[\p{L}\p{N}]/u.test(char.char);
    for (let i = head; i < chars.length - tail; i++) {
      if (i === head || !isWord(chars[i]) || !isWord(chars[i - 1])) starts.push(i);
    }
    return [...starts, chars.length - tail];
  };
  const a = wordsOf(now);
  const b = wordsOf(old);
  const [n, m] = [a.length - 1, b.length - 1];
  if (n < 1 || m < 1 || n > WORDS_MAX || m > WORDS_MAX) return found;
  const equal = (i: number, j: number) => {
    const length = a[i + 1]! - a[i]!;
    if (length !== b[j + 1]! - b[j]!) return false;
    for (let k = 0; k < length; k++) if (!same(now[a[i]! + k], old[b[j]! + k])) return false;
    return true;
  };
  /** The most words that can be kept from `i` and `j` on. */
  const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      best[i]![j] = equal(i, j)
        ? best[i + 1]![j + 1]! + 1
        : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
    }
  }
  for (let i = 0, j = 0; i < n && j < m;) {
    if (equal(i, j)) {
      for (let k = a[i]!; k < a[i + 1]!; k++) found[k] = b[j]! + k - a[i]!;
      i++;
      j++;
    } else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
  return found;
}

/** Adds a part to the file, with what says that it is there. */
function addPart(parts: Parts, name: string, kind: string, xml: string) {
  const types = xmlPart(parts, '[Content_Types].xml')!;
  const override = types.createElementNS(types.documentElement!.namespaceURI, 'Override');
  override.setAttribute('PartName', `/word/${name}.xml`);
  override.setAttribute('ContentType', `${TYPE}.${kind}+xml`);
  types.documentElement!.appendChild(override);
  parts['[Content_Types].xml'] = serialize(types);

  const path = 'word/_rels/document.xml.rels';
  const space = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const rels = parseXml(partText(parts, path) ?? `<Relationships xmlns="${space}"/>`);
  const rel = rels.createElementNS(space, 'Relationship');
  rel.setAttribute('Id', `rIdOwn${name}`);
  rel.setAttribute('Type', `${REL}/${name}`);
  rel.setAttribute('Target', `${name}.xml`);
  rels.documentElement!.appendChild(rel);
  parts[path] = serialize(rels);
  parts[`word/${name}.xml`] = strToU8(xml);
}

/** The styles and lists of a file, to which some may have to be added. */
function helpers(parts: Parts, styleOf: WordFile['styleOf']) {
  let styles: Document | undefined;
  let numbering: Document | undefined;
  const open = (name: string, kind: string) => {
    const path = `word/${name}.xml`;
    if (!Object.hasOwn(parts, path)) addPart(parts, name, kind, `<w:${kind} xmlns:w="${NS}"/>`);
    return xmlPart(parts, path)!;
  };
  const headings = new Map<number, string>();
  const lists = new Map<boolean, string>();

  return {
    /** The id of the style of a heading. */
    headingStyle(level: number): string {
      let id = headings.get(level);
      if (id) return id;
      styles ??= open('styles', 'styles');
      const root = styles.documentElement!;
      const found = children(root, 'style').find(
        (el) => attr(child(el, 'name'), 'val')?.toLowerCase() === `heading ${level}`,
      );
      id = attr(found, 'styleId') ?? undefined;
      if (!id) {
        id = `OwnHeading${level}`;
        const style = make(styles, 'style', { type: 'paragraph', styleId: id });
        add(style, make(styles, 'name', { val: `heading ${level}` }));
        const props = add(style, make(styles, 'pPr'));
        add(props, make(styles, 'keepNext'));
        add(props, make(styles, 'spacing', { before: '240', after: '80' }));
        add(props, make(styles, 'outlineLvl', { val: String(level - 1) }));
        const look = add(style, make(styles, 'rPr'));
        add(look, make(styles, 'b'));
        look.appendChild(make(styles, 'sz', { val: String(Math.max(22, 36 - level * 4)) }));
        root.appendChild(style);
      }
      headings.set(level, id);
      return id;
    },
    /** The id of a list that starts to count anew. */
    newList(ordered: boolean, first = 1, depth = 0): string {
      numbering ??= open('numbering', 'numbering');
      const root = numbering.documentElement!;
      const next = (name: string, key: string) =>
        String(Math.max(0, ...children(root, name).map((el) => Number(attr(el, key)) || 0)) + 1);
      let kind = lists.get(ordered);
      if (!kind) {
        kind = next('abstractNum', 'abstractNumId');
        const own = make(numbering, 'abstractNum', { abstractNumId: kind });
        add(own, make(numbering, 'multiLevelType', { val: 'hybridMultilevel' }));
        for (let i = 0; i < 9; i++) {
          const level = add(own, make(numbering, 'lvl', { ilvl: String(i) }));
          const format = ordered ? ['decimal', 'lowerLetter', 'lowerRoman'][i % 3]! : 'bullet';
          add(level, make(numbering, 'start', { val: '1' }));
          add(level, make(numbering, 'numFmt', { val: format }));
          add(level, make(numbering, 'lvlText', { val: ordered ? `%${i + 1}.` : '•' }));
          add(level, make(numbering, 'lvlJc', { val: 'left' }));
          const props = add(level, make(numbering, 'pPr'));
          props.appendChild(
            make(numbering, 'ind', { left: String(720 * (i + 1)), hanging: '360' }),
          );
        }
        // All of these come before the first `num`.
        root.insertBefore(own, child(root, 'num') ?? null);
        lists.set(ordered, kind);
      }
      const id = next('num', 'numId');
      const num = make(numbering, 'num', { numId: id });
      add(num, make(numbering, 'abstractNumId', { val: kind }));
      const starts = new Map([
        [0, 1],
        [depth, first],
      ]);
      for (const [level, val] of starts) {
        const start = add(num, make(numbering, 'lvlOverride', { ilvl: String(level) }));
        add(start, make(numbering, 'startOverride', { val: String(val) }));
      }
      const last = children(root, 'num').at(-1);
      root.insertBefore(num, last ? last.nextSibling : null);
      return id;
    },
    styleOf,
    save() {
      if (styles) parts['word/styles.xml'] = serialize(styles);
      if (numbering) parts['word/numbering.xml'] = serialize(numbering);
    },
  };
}

/**
 * The file with `blocks` in the place of what it holds. A block, row or cell with an `id`
 * is the one of the file that `readWord` gave that id: where it is unchanged it is not
 * touched, and where it changed it keeps its look. Everything the app does not know stays
 * as it is; `losses` tells what a changed paragraph could not keep.
 */
export function writeWord(source: Parts, blocks: Block[]): { parts: Parts; losses: WordLoss[] } {
  const parts = { ...source };
  const doc = xmlPart(parts, WORD_MAIN)!;
  const { body, sources, objects, styleOf } = openWord(parts, doc);
  const help = helpers(parts, styleOf);
  const losses = new Set<WordLoss>();
  const used = new Set<number>();
  const usedObjects = new Set<number>();
  // As they were before anything is changed: a paragraph that was split is asked twice.
  const segments = new Map<Element, Segment[]>();
  const segmentsIn = (el: Element) => {
    let found = segments.get(el);
    if (!found) segments.set(el, (found = segmentsOf(el, styleOf)));
    return found;
  };

  function objectOf(id: number): Element | null {
    const object = objects.get(id);
    if (!object?.element) return null;
    const element = usedObjects.has(id)
      ? (object.element.cloneNode(true) as Element)
      : object.element;
    usedObjects.add(id);
    // A formula stands beside runs, not in one.
    if (object.run === object.element) return element;
    const run = object.run.cloneNode(false) as Element;
    const props = child(object.run, 'rPr');
    if (props) run.appendChild(props.cloneNode(true));
    run.appendChild(element);
    return run;
  }

  function lookOf(from: Segment | undefined, bold: boolean, italic: boolean): Element | null {
    const old = child(from?.run, 'rPr');
    if (!old && !bold && !italic) return null;
    const props = old ? (old.cloneNode(true) as Element) : make(doc, 'rPr');
    const style = styleOf(attr(child(props, 'rStyle'), 'val'));
    const set = (name: 'b' | 'i', on: boolean, byStyle: boolean, before: string[]) => {
      if ((isOn(props, name) ?? byStyle) === on) return;
      drop(child(props, name));
      if (on !== byStyle) putAfter(props, make(doc, name, on ? {} : { val: '0' }), before);
    };
    set('b', bold, style.bold, BEFORE_BOLD);
    set('i', italic, style.italic, BEFORE_ITALIC);
    return props;
  }

  function writeRuns(el: Element, runs: Run[], from: Segment[]) {
    const old: Char[] = from.flatMap((segment): Char[] =>
      segment.object
        ? [{ ...segment, char: '\ufffc', from: segment }]
        : Array.from(segment.text, (char) => ({ ...segment, char, from: segment })),
    );
    const now: Char[] = runs.flatMap(({ text, bold = false, italic = false, id, object }) =>
      object
        ? [{ char: '\ufffc', bold, italic, id }]
        : Array.from(cleanText(text), (char) => ({ char, bold, italic })),
    );
    // What is the same keeps its look; the rest takes that of its neighbour.
    const same = (a: Char | undefined, b: Char | undefined) =>
      a !== undefined &&
      a.char === b?.char &&
      (a.id === undefined || objects.get(a.id)?.element === b.from?.element);
    const kept = matches(now, old, same);
    for (const [i, char] of now.entries()) {
      if (kept[i] !== undefined) {
        char.from = old[kept[i]]!.from;
        continue;
      }
      const before = i > 0 ? now[i - 1]!.from : undefined;
      let next = i + 1;
      while (next < now.length && kept[next] === undefined) next++;
      const after = next < now.length ? old[kept[next]!]!.from : undefined;
      const like = before ?? after ?? old[0]?.from;
      // Written between two words of a link it is part of it, but not at its ends.
      const link = before && before.link === after?.link ? before.link : null;
      char.from = like && { ...like, link };
    }

    for (const element of children(el)) {
      if (!['pPr', 'bookmarkStart', 'bookmarkEnd'].includes(element.localName!)) drop(element);
    }
    let link: Element | null = null;
    let holder = el;
    let text: Element | null = null;
    let last: Char | undefined;
    let run = el;
    for (const char of now) {
      const to = char.from?.link ?? null;
      if (to !== link) {
        link = to;
        holder = to ? add(el, to.cloneNode(false) as Element) : el;
        last = undefined;
      }
      if (char.id !== undefined) {
        const object = objectOf(char.id);
        if (object) holder.appendChild(object);
        last = undefined;
        continue;
      }
      if (
        !last ||
        last.from?.run !== char.from?.run ||
        last.bold !== char.bold ||
        last.italic !== char.italic
      ) {
        run = add(holder, make(doc, 'r'));
        const look = lookOf(char.from, char.bold, char.italic);
        if (look) run.appendChild(look);
        text = null;
      }
      last = char;
      if (char.char === '\t' || char.char === '\n') {
        add(run, make(doc, char.char === '\t' ? 'tab' : 'br'));
        text = null;
        continue;
      }
      if (!text) {
        text = add(run, make(doc, 't'));
        text.setAttribute('xml:space', 'preserve');
      }
      text.textContent += char.char;
    }
  }

  /** The list of the paragraph before, which a new item of its kind goes on. */
  let current: { ordered: boolean; id: string; isNew: boolean } | null = null;
  /** The last numbered list and what comes next in it, by depth: text may stand between. */
  let counted: { id: string; next: number[] } | null = null;

  /** The list a new item is in. */
  function listFor({ ordered, depth, start = 1 }: ListMark): { id: string; isNew: boolean } {
    const isNext = start === (counted?.next[depth] ?? 1);
    // Many write 1. before every item.
    const goesOn = !ordered || !current?.isNew || start === 1 || depth > 0 || isNext;
    if (current?.ordered === ordered && goesOn) return current;
    if (ordered && start > 1 && counted && isNext) return { id: counted.id, isNew: true };
    return { id: help.newList(ordered, start, depth), isNew: true };
  }

  function count({ ordered, depth, label, start }: ListMark, id: string, isNew: boolean) {
    if (!ordered) return;
    const shown = isNew ? undefined : /^(\d+)[.)]$/.exec(label)?.[1];
    if (!isNew && shown === undefined) {
      counted = null;
      return;
    }
    const next = counted?.id === id ? counted.next.slice(0, depth + 1) : [];
    next[depth] = Number(shown ?? next[depth] ?? start ?? 1) + 1;
    counted = { id, next };
  }

  function writeParagraph(el: Element, now: Paragraph, was: Paragraph | undefined) {
    const from = was ? segmentsIn(el) : [];
    writeProps(el, now, was);
    if (!was || !sameRuns(was.runs, now.runs)) {
      if (was) {
        for (const element of Array.from(el.getElementsByTagName('*'))) {
          const loss = Object.hasOwn(LOSSES, element.localName!) && LOSSES[element.localName!];
          if (loss) losses.add(loss);
          const holder = element.localName === 'vanish' && element.parentNode?.parentNode;
          if (holder && (holder as Element).localName === 'r') losses.add('hidden');
        }
      }
      writeRuns(el, now.runs, from);
    }
  }

  function writeProps(el: Element, now: Paragraph, was: Paragraph | undefined) {
    let listId = now.list?.id;
    let isNew = false;
    if (now.list && listId === undefined) ({ id: listId, isNew } = listFor(now.list));
    if (now.list) count(now.list, listId!, now.list.id === undefined);
    current = now.list ? { ordered: now.list.ordered, id: listId!, isNew } : null;
    const list = now.list && { ...now.list, id: listId! };
    const newHeading = now.heading !== (was?.heading ?? 0);
    const newList = !sameList(list, was?.list ?? null);
    if (!newHeading && !newList) return;

    let props = child(el, 'pPr');
    if (!props) {
      props = make(doc, 'pPr');
      el.insertBefore(props, el.firstChild);
    }
    if (newHeading) {
      drop(child(props, 'pStyle'));
      drop(child(props, 'outlineLvl'));
      if (now.heading > 0) {
        putAfter(props, make(doc, 'pStyle', { val: help.headingStyle(now.heading) }), []);
      }
    }
    if (newList || newHeading) {
      const style = attr(child(props, 'pStyle'), 'val');
      if (!list && style === 'ListParagraph') drop(child(props, 'pStyle'));
      const byStyle = styleOf(attr(child(props, 'pStyle'), 'val')).numPr;
      drop(child(props, 'numPr'));
      const sameAsStyle = byStyle?.id === list?.id && Number(byStyle?.level ?? 0) === list?.depth;
      if (list ? !sameAsStyle : byStyle?.id) {
        const numPr = make(doc, 'numPr');
        if (list) add(numPr, make(doc, 'ilvl', { val: String(list.depth) }));
        // "0" takes away the list the style has.
        add(numPr, make(doc, 'numId', { val: list ? list.id : '0' }));
        putAfter(props, numPr, BEFORE_NUM);
      }
      // The place of the old list on the page.
      if (newList && was?.list) drop(child(props, 'ind'));
    }
  }

  // Parts that are there more than once, such as both halves of a split paragraph: what
  // the copies are made of, without the rows, cells and blocks that get there anyway.
  const originals = new Map<number, Element>();
  const seen = new Set<number>();
  const look = ({ id }: { id?: number }) => {
    if (id === undefined) return;
    const element = seen.has(id) && sources.get(id)?.element;
    seen.add(id);
    if (!element || originals.has(id)) return;
    const copy = element.cloneNode(true) as Element;
    const inner = { tbl: ['tr'], tr: ['tc'], tc: ['p', 'tbl', 'sdt'] }[element.localName!];
    if (inner) for (const el of children(copy, ...inner)) drop(el);
    originals.set(id, copy);
  };
  const lookAt = (block: Block) => {
    look(block);
    if (block.type !== 'table') return;
    for (const row of block.rows) {
      look(row);
      for (const cell of row.cells) {
        look(cell);
        cell.blocks.forEach(lookAt);
      }
    }
  };
  blocks.forEach(lookAt);

  /** The element for a part with an `id`: that one, or a copy when it is there already. */
  function elementFor(id: number | undefined, name: string): Element | null {
    const element = id === undefined ? undefined : sources.get(id)?.element;
    if (!element || element.localName !== name) return null;
    if (!used.has(id!)) {
      used.add(id!);
      return element;
    }
    const copy = originals.get(id!)!.cloneNode(true) as Element;
    // Names a paragraph has only once.
    for (const el of [copy, ...Array.from(copy.getElementsByTagName('*'))]) {
      for (const key of ['w14:paraId', 'w14:textId']) el.removeAttribute(key);
      if (el.localName === 'sectPr' || el.localName?.startsWith('bookmark')) drop(el);
    }
    return copy;
  }

  /** Puts `element` behind `last`, or first in `parent`; one already on its way stays. */
  function place(parent: Element, element: Element, last: Element | null, first: string[]) {
    if (last) last.parentNode!.insertBefore(element, last.nextSibling);
    else putAfter(parent, element, first);
  }

  function writeBlocks(parent: Element, now: Block[]) {
    let last: Element | null = null;
    let lastId = 0;
    for (const block of now) {
      const { id } = block;
      const source = id === undefined ? undefined : sources.get(id);
      const isFirstUse = id !== undefined && !used.has(id);
      const name = block.type === 'table' ? 'tbl' : 'p';
      const found = elementFor(id, name);
      const element = found ?? (block.type === 'table' ? newTable() : make(doc, 'p'));
      const stays = found && isFirstUse && source?.parent === parent && id > lastId;
      if (stays) lastId = id;
      else place(parent, element, last, ['tcPr']);
      last = element;
      const was = found ? source?.block : undefined;
      if (block.type === 'paragraph') writeParagraph(element, block, was as Paragraph | undefined);
      else {
        current = null;
        writeTable(element, block, was as Table | undefined);
        current = null;
      }
    }
    // A cell ends with a paragraph, or Word does not open the file.
    const end = children(parent).at(-1);
    if (parent.localName === 'tc' && end?.localName !== 'p') add(parent, make(doc, 'p'));
  }

  function newTable(): Element {
    const table = make(doc, 'tbl');
    const props = add(table, make(doc, 'tblPr'));
    add(props, make(doc, 'tblW', { w: '5000', type: 'pct' }));
    const borders = add(props, make(doc, 'tblBorders'));
    for (const side of ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']) {
      add(borders, make(doc, side, { val: 'single', sz: '4', space: '0', color: 'auto' }));
    }
    add(table, make(doc, 'tblGrid'));
    return table;
  }

  const widthOf = (cell: Element) => Number(attr(child(child(cell, 'tcPr'), 'tcW'), 'w')) || 0;

  function writeTable(table: Element, now: Table, was: Table | undefined) {
    let last: Element | null = null;
    for (const row of now.rows) {
      const old = was?.rows.find((r) => r.id !== undefined && r.id === row.id);
      let element = elementFor(row.id, 'tr');
      if (!element) {
        element = make(doc, 'tr');
        const like = last ?? children(table, 'tr')[0];
        const props = child(like, 'trPr')?.cloneNode(true) as Element | undefined;
        if (props) {
          drop(child(props, 'tblHeader'));
          element.appendChild(props);
        }
      }
      if (element.parentNode !== table || !old) {
        place(table, element, last, ['tblPr', 'tblGrid', 'bookmarkStart', 'bookmarkEnd']);
      }
      writeCells(element, row, last);
      last = element;
    }
    const count = (t: Table | undefined) => t?.rows[0]?.cells.length;
    if (!was || count(was) !== count(now)) fitColumns(table, now);
  }

  function writeCells(row: Element, { cells }: TableRow, above: Element | null) {
    let last: Element | null = null;
    for (const [i, cell] of cells.entries()) {
      let element = elementFor(cell.id, 'tc');
      if (!element) {
        element = make(doc, 'tc');
        // Looks like the cell above, or beside it.
        const like = above && above.localName === 'tr' ? children(above, 'tc')[i] : last;
        const props = child(like, 'tcPr')?.cloneNode(true) as Element | undefined;
        if (props) {
          for (const name of ['gridSpan', 'vMerge']) drop(child(props, name));
          element.appendChild(props);
        }
      }
      if (element.parentNode !== row || !last) {
        if (element.parentNode !== row || children(row, 'tc')[0] !== element) {
          place(row, element, last, ['tblPrEx', 'trPr']);
        }
      } else if (last.nextSibling !== element) place(row, element, last, []);
      writeBlocks(element, blocksOf(cell));
      last = element;
    }
  }

  const blocksOf = ({ blocks: inside }: TableCell): Block[] =>
    inside.length > 0 ? inside : [{ type: 'paragraph', heading: 0, list: null, runs: [] }];

  /** As wide together as before, or as a page. */
  function fitColumns(table: Element, { rows }: Table) {
    const grid = child(table, 'tblGrid');
    const old = children(grid, 'gridCol').map((col) => Number(attr(col, 'w')) || 0);
    const total = old.reduce((sum, w) => sum + w, 0) || 9_000;
    const count = Math.max(1, ...rows.map((row) => row.cells.length));
    // Only tables without joined cells get other columns, so each cell is one.
    const first = children(children(table, 'tr')[0], 'tc');
    const raw = Array.from({ length: count }, (_, i) => {
      const cell = first[i];
      return (cell && widthOf(cell)) || total / count;
    });
    const sum = raw.reduce((a, b) => a + b, 0);
    const widths = raw.map((w) => String(Math.round((w * total) / sum)));
    if (grid) {
      for (const col of children(grid)) drop(col);
      for (const w of widths) add(grid, make(doc, 'gridCol', { w }));
    }
    for (const row of children(table, 'tr')) {
      for (const [i, cell] of children(row, 'tc').entries()) {
        let props = child(cell, 'tcPr');
        if (!props) {
          props = make(doc, 'tcPr');
          cell.insertBefore(props, cell.firstChild);
        }
        drop(child(props, 'tcW'));
        putAfter(props, make(doc, 'tcW', { w: widths[i] ?? widths[0]!, type: 'dxa' }), [
          'cnfStyle',
        ]);
      }
    }
  }

  writeBlocks(body, blocks);
  for (const [id, { element }] of sources) {
    if (used.has(id)) continue;
    // The end of a section: its paper size and headers stay, on an empty line.
    if (child(child(element, 'pPr'), 'sectPr')) {
      for (const inner of children(element)) if (inner.localName !== 'pPr') drop(inner);
    } else drop(element);
  }
  parts[WORD_MAIN] = serialize(doc);
  help.save();
  return { parts, losses: [...losses] };
}
