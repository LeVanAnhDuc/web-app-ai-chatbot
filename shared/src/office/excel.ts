import ssf from 'ssf';
import {
  attr,
  child,
  children,
  OfficeError,
  partText,
  relations,
  xmlPart,
  type Parts,
} from './package';

export interface Cell {
  /** From 0: A is 0. */
  col: number;
  /** As Excel shows it. */
  text: string;
  value: string | number | boolean;
  /** Without the "=". Of a formula that is shared with other cells only the first has it. */
  formula?: string;
  bold?: true;
}

export interface Row {
  /** From 0. */
  row: number;
  cells: Cell[];
}

export interface Sheet {
  rows: Row[];
  /** How many rows and columns hold something. */
  rowCount: number;
  colCount: number;
  /** Width of columns in characters, where the file says it. */
  widths: Map<number, number>;
  /** There was more than was asked for. */
  cut: boolean;
}

export interface SheetInfo {
  name: string;
  hidden: boolean;
  /** Has charts or pictures, which are not read. */
  drawings: boolean;
  path: string;
}

export interface Workbook {
  sheets: SheetInfo[];
  read(sheet: SheetInfo, max?: { rows?: number; cols?: number }): Sheet;
}

export const EXCEL_MAIN = 'xl/workbook.xml';
/** What Excel itself allows. */
const ROWS_MAX = 1_048_576;
const COLS_MAX = 16_384;

/** 0 is A, 26 is AA. */
export function columnName(col: number): string {
  let name = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** "B12" is column 1, row 11; null when it is no such place. */
export function parseRef(ref: string): { col: number; row: number } | null {
  const [, name, digits] = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/i.exec(ref) ?? [];
  if (!name || !digits) return null;
  const col = [...name.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const row = Number(digits) - 1;
  return col < COLS_MAX && row < ROWS_MAX ? { col, row } : null;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** The text of XML that was not parsed. */
export function unescapeXml(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name as string] ?? all;
    const code = hex ? parseInt(hex as string, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/** Excel writes control characters as `_x000D_`. */
const plain = (text: string) =>
  unescapeXml(text)
    .replace(/_x([\da-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\r\n?/g, '\n');

// Sheets can hold millions of cells: they are read by these patterns, never as a tree.
const P = '(?:\\w+:)?';
const SI = new RegExp(`<${P}si(?:\\s[^>]*)?(?:/>|>([^]*?)</${P}si>)`, 'g');
const PHONETIC = new RegExp(`<${P}rPh[\\s>][^]*?</${P}rPh>`, 'g');
const T = new RegExp(`<${P}t(?:\\s[^>]*)?>([^<]*)</${P}t>`, 'g');
export const ROW = new RegExp(`<${P}row(\\s[^>]*?)?(?:/>|>([^]*?)</${P}row>)`, 'g');
export const CELL = new RegExp(`<${P}c(\\s[^>]*?)?(?:/>|>([^]*?)</${P}c>)`, 'g');
const V = new RegExp(`<${P}v(?:\\s[^>]*)?>([^<]*)</${P}v>`);
const F = new RegExp(`<${P}f(?:\\s[^>]*)?>([^<]*)</${P}f>`);

/** An attribute in the text of a tag. */
export const attribute = (tag: string | undefined, name: string): string | undefined => {
  const found = new RegExp(`\\s${name}="([^"]*)"`).exec(tag ?? '')?.[1];
  return found === undefined ? undefined : unescapeXml(found);
};

const texts = (xml: string) =>
  plain(Array.from(xml.replace(PHONETIC, '').matchAll(T), (m) => m[1]).join(''));

interface Look {
  format: string | number;
  bold: boolean;
}

/** Dates in the way of the computer that shows them: written here so that none is misread. */
const DATES: Record<number, string> = { 14: 'yyyy-mm-dd', 22: 'yyyy-mm-dd hh:mm' };

function readLooks(parts: Parts, path: string | undefined): Look[] {
  const root = path === undefined ? undefined : xmlPart(parts, path)?.documentElement;
  const formats = new Map(
    children(child(root ?? null, 'numFmts')).map((el) => [
      Number(attr(el, 'numFmtId')),
      attr(el, 'formatCode') ?? 'General',
    ]),
  );
  const fonts = children(child(root ?? null, 'fonts')).map((font) => {
    const b = child(font, 'b');
    return b !== undefined && !['0', 'false'].includes(attr(b, 'val') ?? '');
  });
  return children(child(root ?? null, 'cellXfs')).map((xf) => {
    const id = Number(attr(xf, 'numFmtId') ?? 0);
    return {
      format: formats.get(id) ?? DATES[id] ?? id,
      bold: fonts[Number(attr(xf, 'fontId') ?? -1)] ?? false,
    };
  });
}

function show(value: number, format: string | number, date1904: boolean): string {
  try {
    return ssf.format(format, value, { date1904 }).trim();
  } catch {
    return String(value);
  }
}

/** Opens an Excel file. Its sheets are read one by one, when they are asked for. */
export function readExcel(parts: Parts): Workbook {
  const book = xmlPart(parts, EXCEL_MAIN)?.documentElement;
  if (!book) throw new OfficeError('no workbook');
  const targets = relations(parts, EXCEL_MAIN);
  const byName = (name: string) => [...targets.values()].find((path) => path.endsWith(name));
  const date1904 = ['1', 'true'].includes(attr(child(book, 'workbookPr'), 'date1904') ?? '');

  const sheets = children(child(book, 'sheets'), 'sheet').flatMap((el): SheetInfo[] => {
    const id = Array.from({ length: el.attributes.length }, (_, i) => el.attributes.item(i)!).find(
      (a) => a.name !== 'sheetId' && a.localName === 'id',
    )?.value;
    const path = targets.get(id ?? '');
    // Sheets that are one chart have no cells.
    if (!path || !/worksheets\//.test(path) || !Object.hasOwn(parts, path)) return [];
    return [
      {
        name: attr(el, 'name') ?? '',
        hidden: (attr(el, 'state') ?? 'visible') !== 'visible',
        drawings: [...relations(parts, path).values()].some((p) => p.includes('/drawings/drawing')),
        path,
      },
    ];
  });

  let shared: string[] | undefined;
  let looks: Look[] | undefined;
  const sharedText = (index: number) => {
    shared ??= Array.from(
      (partText(parts, byName('sharedStrings.xml') ?? '') ?? '').matchAll(SI),
      (m) => texts(m[1] ?? ''),
    );
    return shared[index] ?? '';
  };

  function readCell(tag: string | undefined, inner: string, col: number): Cell | null {
    const look = (looks ??= readLooks(parts, byName('styles.xml')))[
      Number(attribute(tag, 's') ?? 0)
    ];
    const type = attribute(tag, 't') ?? 'n';
    const raw = V.exec(inner)?.[1];
    const formula = F.exec(inner)?.[1];
    let value: Cell['value'];
    let text: string;
    if (type === 'inlineStr') text = value = texts(inner);
    else if (raw === undefined) {
      if (!formula) return null;
      text = value = '';
    } else if (type === 's') text = value = sharedText(Number(raw));
    else if (type === 'b') {
      value = raw === '1';
      text = value ? 'TRUE' : 'FALSE';
    } else if (type === 'n') {
      value = Number(raw);
      text = Number.isFinite(value) ? show(value, look?.format ?? 0, date1904) : raw;
    } else text = value = plain(raw);
    if (text === '' && !formula) return null;
    return {
      col,
      text,
      value,
      ...(formula && { formula: plain(formula) }),
      ...(look?.bold && { bold: true as const }),
    };
  }

  return {
    sheets,
    read({ path }, { rows: rowsMax = ROWS_MAX, cols: colsMax = COLS_MAX } = {}) {
      const xml = partText(parts, path) ?? '';
      const rows: Row[] = [];
      let next = 0;
      let rowCount = 0;
      let colCount = 0;
      let cut = false;
      for (const [, tag, inner] of xml.matchAll(ROW)) {
        const row = Number(attribute(tag, 'r') ?? next + 1) - 1;
        next = row + 1;
        if (!inner || !(row >= 0 && row < ROWS_MAX)) continue;
        const cells: Cell[] = [];
        let nextCol = 0;
        for (const [, cellTag, cellInner] of inner.matchAll(CELL)) {
          const col = parseRef(attribute(cellTag, 'r') ?? '')?.col ?? nextCol;
          nextCol = col + 1;
          if (!cellInner) continue;
          if (row >= rowsMax || col >= colsMax) {
            cut = true;
            continue;
          }
          const cell = readCell(cellTag, cellInner, col);
          if (!cell) continue;
          cells.push(cell);
          colCount = Math.max(colCount, col + 1);
        }
        if (cells.length > 0) {
          rows.push({ row, cells });
          rowCount = row + 1;
        }
        if (row >= rowsMax && cut) break;
      }
      const widths = new Map<number, number>();
      for (const [tag] of xml.matchAll(new RegExp(`<${P}col\\s[^>]*>`, 'g'))) {
        const from = Number(attribute(tag, 'min')) - 1;
        const to = Math.min(Number(attribute(tag, 'max')), colCount);
        const width = Number(attribute(tag, 'width'));
        for (let col = from; col < to && width >= 0; col++) widths.set(col, width);
      }
      return { rows, rowCount, colCount, widths, cut };
    },
  };
}

/** An Excel file as text, for an AI: each row with its number, each formula beside its result. */
export function excelText(parts: Parts, maxChars: number): string {
  const book = readExcel(parts);
  const filled = book.sheets.map((info) => ({ info, sheet: book.read(info, { rows: 20_000 }) }));
  if (filled.every(({ sheet }) => sheet.rows.length === 0)) return '';
  let out = '';
  for (const { info, sheet } of filled) {
    if (out.length > maxChars) break;
    const { rows, rowCount, colCount } = sheet;
    const size = rows.length ? `A1:${columnName(colCount - 1)}${rowCount}` : 'empty';
    out += `${out ? '\n' : ''}## Sheet ${JSON.stringify(info.name)} (${size}${info.hidden ? ', hidden' : ''}${info.drawings ? ', has charts or pictures that are not shown here' : ''})\n`;
    if (rows.length === 0) continue;
    out += `\t${Array.from({ length: colCount }, (_, i) => columnName(i)).join('\t')}\n`;
    for (const { row, cells } of rows) {
      const line: string[] = Array.from({ length: cells.at(-1)!.col + 1 }, () => '');
      for (const { col, text, formula } of cells) {
        const shown = text.replace(/[\t\n]+/g, ' ');
        line[col] = formula ? `${shown} {=${formula}}` : shown;
      }
      out += `${row + 1}\t${line.join('\t')}\n`;
      if (out.length > maxChars) break;
    }
  }
  return out;
}
