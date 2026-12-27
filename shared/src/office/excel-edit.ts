import { strToU8 } from 'fflate';
import {
  attribute,
  CELL,
  columnName,
  EXCEL_MAIN,
  formulaOf,
  openBook,
  P,
  parseRef,
  plain,
  readWidths,
  ROW,
  sameSheet,
  texts,
  unescapeXml,
  type Cell,
  type OpenBook,
  type Row,
  type SharedFormulas,
  type Sheet,
  type SheetInfo,
} from './excel';
import {
  CellError,
  evaluate,
  shiftFormula,
  shiftPlaces,
  shiftSpan,
  tokensOf,
  type Area,
  type Cells,
  type Shift,
  type Value,
} from './formula';
import { EditError, partText, relations, type Parts } from './package';

export type { Shift };

/** One change of a workbook. Rows and columns from 0. */
export type ExcelOp =
  | {
      op: 'set';
      sheet: string;
      row: number;
      col: number;
      /** A text that starts with "=" is a formula; null empties the cell. */
      value: string | number | boolean | null;
      /** `value` is what was typed, still to be read the way the cell shows its values. */
      typed?: true;
    }
  | { op: 'shift'; sheet: string; shift: Shift }
  | { op: 'addSheet'; name: string };

/** What a change of rows or columns may leave wrong. */
export type ExcelLoss = 'pivot';

/** Their results count from 1900, which is wrong in a workbook that counts from 1904. */
const COUNTS_DAYS = /\b(?:DATE|YEAR|MONTH|DAY|WEEKDAY|EDATE|EOMONTH|DATEDIF|TODAY|NOW|TEXT)\(/i;
const ROWS_MAX = 1_048_576;
const COLS_MAX = 16_384;
/** Of one text in a cell, as in Excel. */
const TEXT_MAX = 32_767;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const SHEET_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const escapeXml = (text: string) =>
  text
    // XML has no room for these.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

interface OwnCell {
  /** All that its tag says but the place and the type. */
  tag: string;
  type: string;
  /** The value as it is written, without the formula. */
  body: string;
  value: Value;
  formula?: string;
  /** Of a formula over several cells, which is kept and not worked out; of a data table alone. */
  formulaTag?: string;
  unknown?: boolean;
}

interface OwnRow {
  tag: string;
  cells: Map<number, OwnCell>;
}

interface OwnSheet {
  info: SheetInfo;
  before: string;
  rows: Map<number, OwnRow>;
  after: string;
  /** What stands before the names of its elements, such as "x:". */
  prefix: string;
  changed: boolean;
}

interface OwnTable {
  path: string;
  sheet: OwnSheet;
  name: string;
  area: Area;
  columns: string[];
  headers: boolean;
  totals: number;
}

const without = (tag: string | undefined, ...names: string[]) =>
  (tag ?? '').replace(new RegExp(`\\s(?:${names.join('|')})="[^"]*"`, 'g'), '');
const styleOf = (cell: OwnCell | undefined) => Number(attribute(cell?.tag, 's') ?? 0);
const isDateFormat = (format: string | number) =>
  typeof format === 'string'
    ? /[dy]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))
    : (format >= 14 && format <= 17) || format === 22;

/** What a person typed into a cell, or an AI sent as text, as a value. */
export function parseInput(
  typed: string,
  format: string | number = 0,
  date1904 = false,
): string | number | boolean | null {
  const text = typed.trim();
  if (text === '') return null;
  // As in Excel: what follows is text, whatever it looks like.
  if (text.startsWith("'")) return text.slice(1);
  if (text.startsWith('=') && text.length > 1) return text;
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === 'true';
  // "007" is a code and not a number.
  const [, number, percent] = /^([+-]?(?:0|[1-9]\d{0,14})(?:\.\d+)?)(%?)$/.exec(text) ?? [];
  if (number) return percent ? Number(number) / 100 : Number(number);
  // As the app shows it.
  if (/^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(text))
    return Number(text.replaceAll(',', ''));
  if (isDateFormat(format)) {
    const monthFirst =
      typeof format === 'string' && /^[^d]*m[^d]*d/i.test(format) && !/^y/i.test(format);
    const [, y, m, d] = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text) ?? [];
    const [, a, b, year] = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text) ?? [];
    const [month, day] = y ? [m, d] : monthFirst ? [a, b] : [b, a];
    const time = Date.UTC(Number(y ?? year), Number(month) - 1, Number(day));
    const date = new Date(time);
    if (date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day)) {
      return (time - (date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30))) / 86_400_000;
    }
  }
  return typed;
}

/** A workbook that is being changed. What it does not know stays in the file as it is. */
export class ExcelBook {
  readonly losses = new Set<ExcelLoss>();
  private readonly parts: Parts;
  private readonly open: OpenBook;
  private readonly sheets: OwnSheet[];
  private readonly tables: OwnTable[];
  private book: string;
  private touched = false;

  constructor(parts: Parts) {
    this.parts = { ...parts };
    this.open = openBook(parts);
    this.book = partText(parts, EXCEL_MAIN)!;
    this.sheets = this.open.sheets.map((info) => this.readSheet(info));
    this.tables = this.sheets.flatMap((sheet) => this.readTables(sheet));
  }

  get infos(): SheetInfo[] {
    return this.sheets.map(({ info }) => info);
  }

  private readSheet(info: SheetInfo): OwnSheet {
    const xml = partText(this.parts, info.path)!;
    const data = new RegExp(
      `<(\\w+:)?sheetData(?:\\s[^>]*)?(?:/>|>([^]*)</(?:\\w+:)?sheetData>)`,
    ).exec(xml);
    if (!data) throw new EditError('the sheet has no cells');
    const rows = new Map<number, OwnRow>();
    const shared: SharedFormulas = new Map();
    let nextRow = 0;
    for (const [, tag, inner] of (data[2] ?? '').matchAll(ROW)) {
      const row = Number(attribute(tag, 'r') ?? nextRow + 1) - 1;
      nextRow = row + 1;
      const cells = new Map<number, OwnCell>();
      let nextCol = 0;
      for (const [, cellTag, cellInner = ''] of (inner ?? '').matchAll(CELL)) {
        const col = parseRef(attribute(cellTag, 'r') ?? '')?.col ?? nextCol;
        nextCol = col + 1;
        cells.set(col, this.readCell(cellTag, cellInner, row, col, shared));
      }
      rows.set(row, { tag: without(tag, 'r', 'spans'), cells });
    }
    return {
      info,
      before: xml.slice(0, data.index),
      rows,
      after: xml.slice(data.index + data[0].length),
      prefix: data[1] ?? '',
      changed: false,
    };
  }

  private readCell(
    tag: string | undefined,
    inner: string,
    row: number,
    col: number,
    shared: SharedFormulas,
  ): OwnCell {
    const type = attribute(tag, 't') ?? 'n';
    const formula = formulaOf(inner, row, col, shared);
    const isDataTable = new RegExp(`<${P}f\\s[^>]*\\bt="dataTable"`).test(inner);
    const body = isDataTable
      ? inner
      : inner.replace(new RegExp(`<${P}f(?:\\s[^>]*?)?(?:/>|>[^<]*</${P}f>)`), '');
    const raw = new RegExp(`<${P}v(?:\\s[^>]*)?>([^<]*)</${P}v>`).exec(body)?.[1];
    let value: Value = null;
    if (type === 'inlineStr') value = texts(body);
    else if (raw !== undefined) {
      if (type === 's') value = this.open.sharedText(Number(raw));
      else if (type === 'b') value = raw === '1';
      else if (type === 'e') value = new CellError(raw);
      else value = type === 'n' ? Number(raw) : plain(raw);
    }
    return {
      tag: without(tag, 'r', 't'),
      type,
      body,
      value,
      ...(formula && {
        formula: formula.formula,
        // LibreOffice and Excel also note there when to work it out, which is no matter.
        ...(attribute(formula.tag, 't') === 'array' && { formulaTag: formula.tag }),
        ...(raw === undefined && { unknown: true }),
      }),
      ...(isDataTable && { formulaTag: ' t="dataTable"' }),
    };
  }

  private related(sheet: OwnSheet, kind: RegExp): string[] {
    return [...relations(this.parts, sheet.info.path).values()].filter(
      (path) => kind.test(path) && Object.hasOwn(this.parts, path),
    );
  }

  private readTables(sheet: OwnSheet): OwnTable[] {
    return this.related(sheet, /\/tables\//).flatMap((path) => {
      const xml = partText(this.parts, path)!;
      const tag = new RegExp(`<${P}table\\s[^>]*>`).exec(xml)?.[0];
      const area = tokensOf(attribute(tag, 'ref') ?? '')[0]?.area;
      if (!tag || !area) return [];
      return [
        {
          path,
          sheet,
          name: attribute(tag, 'displayName') ?? attribute(tag, 'name') ?? '',
          area: { ...area, sheet: sheet.info.name },
          columns: Array.from(
            xml.matchAll(new RegExp(`<${P}tableColumn\\s[^>]*>`, 'g')),
            ([column]) => attribute(column, 'name') ?? '',
          ),
          headers: attribute(tag, 'headerRowCount') !== '0',
          totals: Number(attribute(tag, 'totalsRowCount') ?? 0),
        },
      ];
    });
  }

  private sheet(name: string): OwnSheet {
    const found = this.sheets.find(({ info }) => sameSheet(info.name, name));
    if (found) return found;
    const names = this.sheets.map(({ info }) => JSON.stringify(info.name)).join(', ');
    throw new EditError(`there is no sheet ${JSON.stringify(name)}; there are ${names}`);
  }

  /** What is typed to get the value the cell has now. */
  input(name: string, row: number, col: number): string {
    const cell = this.sheet(name).rows.get(row)?.cells.get(col);
    if (!cell) return '';
    const { value, formula } = cell;
    if (formula !== undefined) return `=${formula}`;
    if (value === null || value instanceof CellError) return '';
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    if (typeof value === 'string') {
      return value !== '' && this.parse(value, cell) !== value ? `'${value}` : value;
    }
    if (!isDateFormat(this.format(cell))) return String(value);
    const shown = this.shown(cell);
    return this.parse(shown, cell) === value ? shown : String(value);
  }

  /** The value of what is typed into a cell. */
  typed(name: string, row: number, col: number, text: string) {
    const sheet = this.sheet(name);
    return this.parse(text, sheet.rows.get(row)?.cells.get(col) ?? this.likeOf(sheet, row, col));
  }

  private parse(text: string, cell: OwnCell | undefined) {
    return parseInput(text, this.format(cell), this.open.date1904);
  }

  /** What a new cell looks like: a line that is added below others looks like them. */
  private likeOf(sheet: OwnSheet, row: number, col: number): OwnCell | undefined {
    const above = sheet.rows.get(row - 1)?.cells.get(col);
    return above && above.value !== null && !this.open.look(styleOf(above))?.bold
      ? above
      : undefined;
  }

  private format(cell: OwnCell | undefined): string | number {
    return this.open.look(styleOf(cell))?.format ?? 0;
  }

  private shown({ value, ...cell }: OwnCell): string {
    if (value === null) return '';
    if (value instanceof CellError) return value.code;
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    if (typeof value === 'string') return value;
    return Number.isFinite(value)
      ? this.open.show(value, this.open.look(Number(attribute(cell.tag, 's') ?? 0)))
      : '';
  }

  /** A sheet as `readExcel` gives it. */
  view(name: string, max: { rows: number; cols: number }): Sheet {
    const { rows: own, before } = this.sheet(name);
    const rows: Row[] = [];
    let colCount = 0;
    let cut = false;
    for (const row of [...own.keys()].sort((a, b) => a - b)) {
      const cells: Cell[] = [];
      for (const [col, cell] of own.get(row)!.cells) {
        const text = this.shown(cell);
        if (text === '' && cell.formula === undefined) continue;
        if (row >= max.rows || col >= max.cols) {
          cut = true;
          continue;
        }
        colCount = Math.max(colCount, col + 1);
        cells.push({
          col,
          text,
          value: cell.value instanceof CellError ? cell.value.code : (cell.value ?? ''),
          ...(cell.formula !== undefined && { formula: cell.formula }),
          ...(cell.unknown && { unknown: true as const }),
          ...(this.open.look(styleOf(cell))?.bold && { bold: true as const }),
        });
      }
      if (cells.length > 0) rows.push({ row, cells: cells.sort((a, b) => a.col - b.col) });
    }
    const rowCount = (rows.at(-1)?.row ?? -1) + 1;
    return { rows, rowCount, colCount, widths: readWidths(before, max.cols), cut };
  }

  /** Makes changes in order, then works out what they change. Throws `EditError`. */
  apply(ops: ExcelOp[]): void {
    this.touched = true;
    /** The cells whose value is another one now, by sheet. */
    const seeds = new Map<OwnSheet, Set<number>>();
    const seed = (sheet: OwnSheet, row: number, col: number) => {
      let found = seeds.get(sheet);
      if (!found) seeds.set(sheet, (found = new Set()));
      found.add(row * COLS_MAX + col);
    };
    for (const op of ops) {
      if (op.op === 'addSheet') this.addSheet(op.name);
      else if (op.op === 'set') this.set(op, seed);
      else {
        // The places noted so far are those of before.
        this.workOut(seeds);
        seeds.clear();
        this.shift(this.sheet(op.sheet), op.shift, seed);
      }
    }
    this.workOut(seeds);
  }

  private set(
    { sheet: name, row, col, value: given, typed }: Extract<ExcelOp, { op: 'set' }>,
    seed: (sheet: OwnSheet, row: number, col: number) => void,
  ) {
    const sheet = this.sheet(name);
    const place = `${columnName(col)}${row + 1}`;
    const like = sheet.rows.get(row)?.cells.get(col) ?? this.likeOf(sheet, row, col);
    const value = typed ? this.parse(String(given ?? ''), like) : given;
    if (!(row >= 0 && row < ROWS_MAX && col >= 0 && col < COLS_MAX)) {
      throw new EditError('there is no such cell', 'room');
    }
    if (typeof value === 'string' && value.length > TEXT_MAX) {
      throw new EditError(`the text for ${place} is too long`, 'room');
    }
    for (const [, ref] of sheet.after.matchAll(
      new RegExp(`<${P}mergeCell\\s+ref="([^"]*)"`, 'g'),
    )) {
      const area = tokensOf(ref!)[0]?.area;
      if (area && isIn(area, row, col) && (row !== area.top || col !== area.left)) {
        const first = `${columnName(area.left)}${area.top + 1}`;
        throw new EditError(
          `${place} is part of the joined cell ${ref}: change ${first}`,
          'joined',
        );
      }
    }
    this.nameTableColumn(sheet, row, col, value);

    let line = sheet.rows.get(row);
    if (!line) sheet.rows.set(row, (line = { tag: '', cells: new Map() }));
    const old = line.cells.get(col);
    if (old?.formulaTag) throw new EditError(`${place} is part of an array formula`, 'formula');
    const style = attribute(like?.tag, 's');
    const tag = old?.tag ?? (style ? ` s="${style}"` : '');
    if (typeof value === 'string' && value.startsWith('=') && value.length > 1) {
      const formula = value.slice(1).trim();
      line.cells.set(col, { tag, type: 'n', body: '', value: null, formula, unknown: true });
    } else line.cells.set(col, { tag, ...written(value, sheet.prefix) });
    sheet.changed = true;
    seed(sheet, row, col);
  }

  /** The head of a table column is written in two places, which have to agree. */
  private nameTableColumn(sheet: OwnSheet, row: number, col: number, value: Value) {
    const table = this.tables.find(
      (t) => t.sheet === sheet && t.headers && row === t.area.top && isIn(t.area, row, col),
    );
    if (!table) return;
    const name = typeof value === 'number' ? String(value) : value;
    const at = col - table.area.left;
    const isTaken = table.columns.some(
      (other, i) => i !== at && typeof name === 'string' && sameSheet(other, name),
    );
    if (typeof name !== 'string' || !name.trim() || name.startsWith('=') || isTaken) {
      throw new EditError('the head of a table column has to be a text of its own', 'table');
    }
    table.columns[at] = name;
    let i = -1;
    const xml = partText(this.parts, table.path)!.replace(
      new RegExp(`(<${P}tableColumn\\s[^>]*?\\sname=")[^"]*"`, 'g'),
      (all, start: string) => (++i === at ? `${start}${escapeXml(name)}"` : all),
    );
    this.parts[table.path] = strToU8(xml);
  }

  private addSheet(name: string) {
    const clean = name.trim();
    if (!clean || clean.length > 31 || /[[\]:*?/\\]|^'|'$/.test(clean)) {
      throw new EditError(
        'the name of a sheet has 1 to 31 characters and none of [ ] : * ? / \\',
        'sheetName',
      );
    }
    if (this.sheets.some(({ info }) => sameSheet(info.name, clean))) {
      throw new EditError(`there is a sheet ${JSON.stringify(clean)} already`, 'sheetName');
    }
    let n = 1;
    while (Object.hasOwn(this.parts, `xl/worksheets/sheet${n}.xml`)) n++;
    const path = `xl/worksheets/sheet${n}.xml`;
    this.parts[path] = strToU8(`<worksheet xmlns="${MAIN_NS}"><sheetData/></worksheet>`);
    this.change('[Content_Types].xml', (xml) =>
      xml.replace(
        /<\/((?:\w+:)?)Types>/,
        `<$1Override PartName="/${path}" ContentType="${SHEET_TYPE}.worksheet+xml"/>$&`,
      ),
    );
    this.change('xl/_rels/workbook.xml.rels', (xml) =>
      xml.replace(
        /<\/((?:\w+:)?)Relationships>/,
        `<$1Relationship Id="rIdOwn${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>$&`,
      ),
    );
    const ids = Array.from(this.book.matchAll(/\ssheetId="(\d+)"/g), (m) => Number(m[1]));
    this.book = this.book.replace(
      /<\/((?:\w+:)?)sheets>/,
      (all, prefix: string) =>
        `<${prefix}sheet name="${escapeXml(clean)}" sheetId="${Math.max(0, ...ids) + 1}" xmlns:r="${REL}" r:id="rIdOwn${n}"/>${all}`,
    );
    this.sheets.push(this.readSheet({ name: clean, hidden: false, drawings: false, path }));
  }

  private change(path: string, how: (xml: string) => string) {
    this.parts[path] = strToU8(how(partText(this.parts, path)!));
  }

  private shift(
    sheet: OwnSheet,
    shift: Shift,
    seed: (sheet: OwnSheet, row: number, col: number) => void,
  ) {
    const { axis, at, count } = shift;
    const { name } = sheet.info;
    const max = axis === 'row' ? ROWS_MAX : COLS_MAX;
    if (!Number.isInteger(at) || !Number.isInteger(count) || at < 0 || at >= max || count === 0) {
      throw new EditError('there are no such rows or columns', 'room');
    }
    const used =
      axis === 'row'
        ? greatest(sheet.rows.keys())
        : greatest(Array.from(sheet.rows.values(), ({ cells }) => greatest(cells.keys())));
    if (count > 0 && used + count >= max) throw new EditError('the sheet is full', 'room');
    for (const { area, sheet: home, headers } of this.tables) {
      if (home !== sheet) continue;
      const [from, to] = axis === 'row' ? [area.top, area.bottom] : [area.left, area.right];
      const inside = count > 0 ? at > from && at <= to : at <= to && at - count > from;
      const takesHead = count < 0 && headers && at <= area.top && at - count > area.top;
      const leaves = shiftSpan(from, to, shift);
      if ((axis === 'col' && inside) || takesHead || !leaves || leaves[1] - leaves[0] < 1) {
        throw new EditError(
          'this goes through a table with a head: change its cells instead',
          'table',
        );
      }
    }

    for (const { cells } of sheet.rows.values()) {
      for (const cell of cells.values()) {
        if (cell.formulaTag && cell.formula === undefined) {
          throw new EditError('this sheet has a what-if data table: its rows stay', 'formula');
        }
      }
    }

    for (const other of this.sheets) {
      for (const [row, line] of other.rows) {
        for (const [col, cell] of line.cells) {
          if (cell.formula === undefined) continue;
          const now = shiftFormula(cell.formula, other.info.name, name, shift);
          if (cell.formulaTag && other === sheet) {
            cell.formulaTag = cell.formulaTag.replace(
              /(\sref=")([^"]*)"/,
              (_, start: string, ref: string) => `${start}${shiftPlaces(ref, shift) ?? ref}"`,
            );
          }
          if (now.formula === cell.formula) continue;
          cell.formula = now.formula;
          other.changed = true;
          if (!now.hit) continue;
          // Noted with the place it is about to have.
          const [to] = shiftSpan(...both(axis === 'row' ? row : col), shift) ?? [-1];
          if (other !== sheet) seed(other, row, col);
          else if (to >= 0) seed(other, axis === 'row' ? to : row, axis === 'row' ? col : to);
        }
      }
    }
    this.moveCells(sheet, shift);
    const text = (xml: string) => shiftRest(xml, name, shift);
    sheet.before = shiftCols(
      sheet.before.replace(new RegExp(`<${P}dimension\\s[^>]*/>`), ''),
      shift,
    );
    sheet.after = text(sheet.after);
    sheet.changed = true;
    // Rules of other sheets can look at this one.
    for (const other of this.sheets) {
      if (other === sheet) continue;
      const after = shiftTexts(other.after, other.info.name, name, shift);
      other.changed ||= after !== other.after;
      other.after = after;
    }
    this.book = this.book.replace(
      new RegExp(`(<${P}definedName\\s[^>]*>)([^<]*)(</)`, 'g'),
      (_, start: string, formula: string, end: string) =>
        start + escapeXml(shiftFormula(unescapeXml(formula), undefined, name, shift).formula) + end,
    );
    for (const path of Object.keys(this.parts)) {
      if (/\/charts\/[^/]*\.xml$/.test(path)) {
        this.change(path, (xml) => shiftTexts(xml, undefined, name, shift));
      }
      if (path.includes('/pivotTables/')) this.losses.add('pivot');
    }
    for (const path of this.related(sheet, /tables\/|omments|\/drawings\//)) {
      this.change(path, (xml) => shiftAnchors(text(xml), shift));
    }
    for (const table of this.tables) {
      if (table.sheet !== sheet) continue;
      const { area } = table;
      const [from, to] = axis === 'row' ? [area.top, area.bottom] : [area.left, area.right];
      const [a, b] = shiftSpan(from, to, shift)!;
      Object.assign(area, axis === 'row' ? { top: a, bottom: b } : { left: a, right: b });
    }
  }

  private moveCells(sheet: OwnSheet, { axis, at, count }: Shift) {
    const move = <T>(map: Map<number, T>, fresh?: (before: T) => T) => {
      const old = [...map].sort(([a], [b]) => a - b);
      map.clear();
      for (const [n, item] of old) {
        if (n < at) map.set(n, item);
        else if (count > 0 || n >= at - count) map.set(n + count, item);
      }
      const before = map.get(at - 1);
      if (fresh && before) for (let i = 0; i < count; i++) map.set(at + i, fresh(before));
    };
    /** Looks like its neighbour, and is empty. */
    const empty = ({ tag }: OwnCell): OwnCell => ({
      tag: without(tag, 'cm', 'vm'),
      type: 'n',
      body: '',
      value: null,
    });
    if (axis === 'col') {
      for (const { cells } of sheet.rows.values()) move(cells, empty);
      return;
    }
    move(sheet.rows, ({ tag, cells }) => ({
      tag: without(tag, 'hidden', 'collapsed', 'outlineLevel'),
      cells: new Map([...cells].map(([col, cell]) => [col, empty(cell)])),
    }));
  }

  /** Works out every formula that depends on the cells in `seeds`. */
  private workOut(seeds: Map<OwnSheet, Set<number>>) {
    if (seeds.size === 0) return;
    const names = this.definedNames();
    const homeOf = (area: Area, home: OwnSheet) =>
      area.sheet === undefined
        ? home
        : this.sheets.find(({ info }) => sameSheet(info.name, area.sheet!));

    function* each(area: Area, sheet: OwnSheet) {
      const { rows } = sheet;
      const lines =
        area.bottom - area.top < rows.size
          ? Array.from({ length: area.bottom - area.top + 1 }, (_, i) => area.top + i)
          : [...rows.keys()].filter((r) => r >= area.top && r <= area.bottom).sort((a, b) => a - b);
      for (const row of lines) {
        const cells = rows.get(row)?.cells;
        if (!cells) continue;
        if (area.left === area.right) {
          const cell = cells.get(area.left);
          if (cell) yield { row, col: area.left, cell };
          continue;
        }
        for (const col of [...cells.keys()].sort((a, b) => a - b)) {
          if (col >= area.left && col <= area.right) yield { row, col, cell: cells.get(col)! };
        }
      }
    }

    const areas = new Map<string, { area?: Area; text: string }[]>();
    const areasOf = (formula: string) => {
      let found = areas.get(formula);
      if (!found) {
        found = tokensOf(formula).filter(
          (t, i, all) => t.area ?? (/^[\p{L}_\\]/u.test(t.text) && all[i + 1]?.text !== '('),
        );
        areas.set(formula, found);
      }
      return found;
    };
    const nameAt = (text: string, home: OwnSheet, row: number) =>
      names.get(text.toLowerCase()) ?? this.tableArea(text, home, row);

    interface Place {
      cell: OwnCell;
      sheet: OwnSheet;
      row: number;
      col: number;
    }
    /** The formulas a formula looks at, or true once it looks at something that changed. */
    function* looksAt({ cell, sheet, row }: Place): Generator<Place | true> {
      if (/\b(?:INDIRECT|OFFSET)\(/i.test(cell.formula!)) yield true;
      for (const { area: own, text } of areasOf(cell.formula!)) {
        if (!own && /^(true|false)$/i.test(text)) continue;
        const area = own ?? nameAt(text, sheet, row);
        // It cannot be told what it looks at.
        if (!area) {
          yield true;
          continue;
        }
        const home = homeOf(area, sheet);
        if (!home) continue;
        if (hasSeed(seeds.get(home), area)) yield true;
        for (const found of each(area, home)) {
          if (found.cell.formula !== undefined) yield { ...found, sheet: home };
        }
      }
    }

    // Both walks keep their own stack: a running balance is a chain of thousands of cells.
    const stale = new Map<OwnCell, boolean>();
    const isStale = (first: Place): boolean => {
      const known = stale.get(first.cell);
      if (known !== undefined) return known;
      stale.set(first.cell, false);
      const path = [{ cell: first.cell, next: looksAt(first) }];
      while (path.length > 0) {
        const { value } = path.at(-1)!.next.next();
        if (!value) {
          path.pop();
          continue;
        }
        const isKnown = value === true || stale.get(value.cell);
        const isSeed =
          value !== true && seeds.get(value.sheet)?.has(value.row * COLS_MAX + value.col);
        if (isKnown === true || isSeed) {
          // So is all that led here.
          for (const { cell } of path) stale.set(cell, true);
          return true;
        }
        if (isKnown === undefined && value !== true) {
          stale.set(value.cell, false);
          path.push({ cell: value.cell, next: looksAt(value) });
        }
      }
      return false;
    };

    const waiting = new Map<OwnCell, Place>();
    for (const sheet of this.sheets) {
      for (const [row, { cells }] of sheet.rows) {
        for (const [col, cell] of cells) {
          if (cell.formula === undefined) continue;
          const place = { cell, sheet, row, col };
          if (seeds.get(sheet)?.has(row * COLS_MAX + col) || isStale(place)) {
            waiting.set(cell, place);
          }
        }
      }
    }

    const running = new Set<OwnCell>();
    const valueOf = (cell: OwnCell): Value => {
      if (waiting.has(cell)) work(cell);
      if (cell.unknown) throw new Error('not known');
      return cell.value;
    };
    const work = (cell: OwnCell) => {
      // It leads back to itself.
      if (running.has(cell)) throw new Error('circle');
      running.add(cell);
      const { sheet, row } = waiting.get(cell)!;
      const cells: Cells = {
        at: (area, r, c) => {
          const home = homeOf(area, sheet);
          if (!home) throw new CellError('#REF!');
          const found = home.rows.get(r)?.cells.get(c);
          return found ? valueOf(found) : null;
        },
        *each(area) {
          const home = homeOf(area, sheet);
          if (!home) throw new CellError('#REF!');
          for (const found of each(area, home)) {
            const value = valueOf(found.cell);
            if (value !== null) yield { row: found.row, col: found.col, value };
          }
        },
        name: (text) => nameAt(text, sheet, row),
      };
      let result: Value | undefined;
      try {
        if (!cell.formulaTag && !(this.open.date1904 && COUNTS_DAYS.test(cell.formula!)))
          result = evaluate(cell.formula!, cells);
      } catch {
        // Better no result than a wrong one: Excel works it out when it opens the file.
      }
      running.delete(cell);
      waiting.delete(cell);
      const { formula, formulaTag, tag } = cell;
      Object.assign(cell, written(result ?? null, sheet.prefix, true), {
        tag,
        formula,
        formulaTag,
        unknown: result === undefined,
      });
      sheet.changed = true;
    };
    // What a formula looks at first, then the formula.
    const seen = new Set<OwnCell>();
    for (const first of [...waiting.values()]) {
      if (seen.has(first.cell)) continue;
      seen.add(first.cell);
      const path = [{ cell: first.cell, next: looksAt(first) }];
      while (path.length > 0) {
        const { cell, next } = path.at(-1)!;
        const { value } = next.next();
        if (!value) {
          path.pop();
          if (waiting.has(cell)) work(cell);
        } else if (value !== true && waiting.has(value.cell) && !seen.has(value.cell)) {
          seen.add(value.cell);
          path.push({ cell: value.cell, next: looksAt(value) });
        }
      }
    }
  }

  private definedNames(): Map<string, Area> {
    return new Map(
      Array.from(
        this.book.matchAll(new RegExp(`<${P}definedName\\s([^>]*)>([^<]*)</`, 'g')),
      ).flatMap(([, tag, text]): [string, Area][] => {
        const tokens = tokensOf(unescapeXml(text!));
        const area = tokens.length === 1 ? tokens[0]!.area : undefined;
        const name = attribute(` ${tag}`, 'name');
        return area && name ? [[name.toLowerCase(), area]] : [];
      }),
    );
  }

  /** "Table1[Price]", and "Table1[[#This Row],[Price]]" as Excel writes `[@Price]`. */
  private tableArea(text: string, home: OwnSheet, row: number): Area | undefined {
    const [, name, inner] = /^([^[]+)\[(.*)\]$/.exec(text) ?? [];
    const table = this.tables.find((t) => name !== undefined && sameSheet(t.name, name));
    if (!table) return undefined;
    const { area, columns, headers, totals } = table;
    const [, own, single] = /^(\[#This Row\],)?\[([^[\]]+)\]$|^/i.exec(inner!) ?? [];
    const col = columns.findIndex((column) => sameSheet(column, single ?? inner!));
    if (col < 0) return undefined;
    const left = area.left + col;
    if (own)
      return home === table.sheet
        ? { ...area, top: row, bottom: row, left, right: left }
        : undefined;
    return {
      ...area,
      top: area.top + (headers ? 1 : 0),
      bottom: area.bottom - totals,
      left,
      right: left,
    };
  }

  /** Makes the first row of a new sheet stand out, and its columns wide enough. */
  dressUp(name: string) {
    const sheet = this.sheet(name);
    const longest: number[] = [];
    for (const [row, { cells }] of sheet.rows) {
      for (const [col, cell] of cells) {
        if (row === 0) cell.tag = ' s="1"';
        longest[col] = Math.max(longest[col] ?? 0, this.shown(cell).length);
      }
    }
    const cols = Array.from(longest, (length = 0, i) => {
      const width = Math.min(60, Math.max(9, length + 3));
      return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`;
    });
    if (cols.length > 0) sheet.before += `<cols>${cols.join('')}</cols>`;
    sheet.changed = true;
  }

  save(): Parts {
    if (!this.touched) return this.parts;
    for (const sheet of this.sheets) {
      if (sheet.changed) this.parts[sheet.info.path] = strToU8(sheetXml(sheet));
    }
    // Excel makes this list anew; a wrong one makes it call the file broken.
    for (const path of Object.keys(this.parts).filter((p) => p.endsWith('calcChain.xml'))) {
      delete this.parts[path];
      this.change('[Content_Types].xml', (xml) =>
        xml.replace(/<(?:\w+:)?Override\s[^>]*calcChain\.xml"[^>]*\/>/, ''),
      );
      this.change('xl/_rels/workbook.xml.rels', (xml) =>
        xml.replace(/<(?:\w+:)?Relationship\s[^>]*calcChain\.xml"[^>]*\/>/, ''),
      );
    }
    this.parts[EXCEL_MAIN] = strToU8(calculateOnLoad(this.book));
    return { ...this.parts };
  }
}

const isIn = ({ top, left, bottom, right }: Area, row: number, col: number) =>
  row >= top && row <= bottom && col >= left && col <= right;
function greatest(numbers: Iterable<number>): number {
  let most = 0;
  for (const n of numbers) if (n > most) most = n;
  return most;
}
/** Looks through the smaller of the two: both can hold thousands. */
function hasSeed(places: Set<number> | undefined, area: Area): boolean {
  if (!places) return false;
  if ((area.bottom - area.top + 1) * (area.right - area.left + 1) > places.size) {
    for (const place of places) {
      if (isIn(area, Math.floor(place / COLS_MAX), place % COLS_MAX)) return true;
    }
    return false;
  }
  for (let row = area.top; row <= area.bottom; row++) {
    for (let col = area.left; col <= area.right; col++) {
      if (places.has(row * COLS_MAX + col)) return true;
    }
  }
  return false;
}
const both = (n: number): [number, number] => [n, n];

/** A value as a cell holds it. `isResult`: of a formula, whose texts are written otherwise. */
function written(
  value: Value,
  prefix: string,
  isResult = false,
): Pick<OwnCell, 'type' | 'body' | 'value'> {
  const v = (text: string) => `<${prefix}v>${text}</${prefix}v>`;
  if (value === null) return { type: 'n', body: '', value };
  if (value instanceof CellError) return { type: 'e', body: v(value.code), value };
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return written(new CellError('#NUM!'), prefix);
  }
  if (typeof value === 'number') return { type: 'n', body: v(String(value)), value };
  if (typeof value === 'boolean') return { type: 'b', body: v(value ? '1' : '0'), value };
  // Excel reads "_x0041_" as "A".
  const text = escapeXml(value.replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_'));
  return isResult
    ? { type: 'str', body: v(text), value }
    : {
        type: 'inlineStr',
        body: `<${prefix}is><${prefix}t xml:space="preserve">${text}</${prefix}t></${prefix}is>`,
        value,
      };
}

function sheetXml({ before, rows, after, prefix: p }: OwnSheet): string {
  const out = [before, `<${p}sheetData>`];
  for (const [row, { tag, cells }] of [...rows].sort(([a], [b]) => a - b)) {
    out.push(`<${p}row r="${row + 1}"${tag}>`);
    for (const [col, cell] of [...cells].sort(([a], [b]) => a - b)) {
      const type = cell.type === 'n' ? '' : ` t="${cell.type}"`;
      const formula =
        cell.formula === undefined
          ? ''
          : `<${p}f${cell.formulaTag ?? ''}>${escapeXml(cell.formula)}</${p}f>`;
      out.push(
        `<${p}c r="${columnName(col)}${row + 1}"${cell.tag}${type}>${formula}${cell.body}</${p}c>`,
      );
    }
    out.push(`</${p}row>`);
  }
  out.push(`</${p}sheetData>`, after);
  return out.join('');
}

/** Some formulas are not worked out here, so Excel does all of them once. */
function calculateOnLoad(book: string): string {
  const tag = new RegExp(`<${P}calcPr(\\s[^>]*?)?/>`);
  if (tag.test(book)) {
    return book.replace(
      tag,
      (all) => `${without(all, 'fullCalcOnLoad').slice(0, -2)} fullCalcOnLoad="1"/>`,
    );
  }
  return book.replace(
    /(<\/(\w+:)?(?:definedNames|sheets)>)(?![^]*<\/(?:\w+:)?definedNames>)/,
    (_, end: string, prefix = '') => `${end}<${prefix}calcPr fullCalcOnLoad="1"/>`,
  );
}

/** Rules that belong to places, each gone with the last of its cells. */
const RULES = [
  'mergeCell',
  'hyperlink',
  'conditionalFormatting',
  'dataValidation',
  'ignoredError',
  'protectedRange',
  'autoFilter',
  'comment',
  'threadedComment',
];

/** What surrounds the cells of the sheet that changed. */
function shiftRest(xml: string, name: string, shift: Shift): string {
  let out = xml;
  for (const rule of RULES) {
    out = out.replace(
      new RegExp(`<((?:\\w+:)?${rule})(?=[\\s>])(?:[^>]*/>|[^]*?</\\1>)`, 'g'),
      (element) => {
        const place =
          /\s(?:sqref|ref)="([^"]*)"/.exec(element)?.[1] ??
          /<(?:\w+:)?sqref>([^<]*)</.exec(element)?.[1];
        if (place === undefined) return element;
        const now = shiftPlaces(place, shift);
        // One cell is not joined with anything.
        const isAlone = /mergeCell$/.test(rule) && /^(\$?[A-Z]+\$?\d+)(?::\1)?$/i.test(now ?? '');
        return now === null || isAlone ? '' : element;
      },
    );
  }
  out = out
    .replace(/(\s(?:sqref|ref)=")([^"]*)"/g, (_, start: string, places: string) => {
      return `${start}${shiftPlaces(places, shift) ?? places}"`;
    })
    .replace(/(<(\w+:)?sqref>)([^<]*)/g, (_, start: string, _p, places: string) => {
      return start + (shiftPlaces(places, shift) ?? places);
    })
    // An element that lost all it held is not allowed; the counts are not needed.
    .replace(
      /<((?:\w+:)?(?:mergeCells|hyperlinks|dataValidations|ignoredErrors))[^>]*>\s*<\/\1>/g,
      '',
    )
    .replace(/(<(?:\w+:)?(?:mergeCells|dataValidations)[^>]*?)\scount="\d+"/g, '$1');
  const breaks = shift.axis === 'row' ? 'rowBreaks' : 'colBreaks';
  out = out.replace(new RegExp(`<(${P}${breaks})[^]*?</\\1>`), (all) =>
    all.replace(/(\sid=")(\d+)"/g, (_, start: string, id: string) => {
      const [to] = shiftSpan(...both(Number(id)), shift) ?? [shift.at];
      return `${start}${to}"`;
    }),
  );
  return shiftTexts(out, name, name, shift);
}

/** Formulas that are the text of an element: of rules and of charts. */
function shiftTexts(xml: string, home: string | undefined, name: string, shift: Shift): string {
  return xml.replace(
    /(<(?:\w+:)?(?:f|formula|formula1|formula2)>)([^<]+)(<)/g,
    (_, start: string, formula: string, end: string) =>
      start + escapeXml(shiftFormula(unescapeXml(formula), home, name, shift).formula) + end,
  );
}

/** Where pictures, charts and notes stand. */
function shiftAnchors(xml: string, shift: Shift): string {
  const names = shift.axis === 'row' ? 'row|Row' : 'col|Column';
  return xml.replace(
    new RegExp(`(<(?:\\w+:)(?:${names})>)(\\d+)(<)`, 'g'),
    (_, start: string, n: string, end: string) => {
      const [to] = shiftSpan(...both(Number(n)), shift) ?? [shift.at];
      return `${start}${to}${end}`;
    },
  );
}

/** The widths of columns. */
function shiftCols(xml: string, shift: Shift): string {
  if (shift.axis === 'row') return xml;
  return xml
    .replace(new RegExp(`<${P}col\\s[^>]*/>`, 'g'), (tag) => {
      const from = Number(attribute(tag, 'min')) - 1;
      const to = Number(attribute(tag, 'max')) - 1;
      const span = shiftSpan(from, to, shift);
      if (!span || span[0] >= COLS_MAX) return '';
      return tag
        .replace(/\smin="\d+"/, ` min="${span[0] + 1}"`)
        .replace(/\smax="\d+"/, ` max="${Math.min(span[1] + 1, COLS_MAX)}"`);
    })
    .replace(new RegExp(`<(${P}cols)>\\s*</\\1>`), '');
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** An Excel file with these sheets, and nothing in them. */
export function emptyExcel(names: string[]): ExcelBook {
  const [first = 'Sheet1', ...others] = names;
  const parts: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/${EXCEL_MAIN}" ContentType="${SHEET_TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${SHEET_TYPE}.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="${EXCEL_MAIN}"/></Relationships>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${MAIN_NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    [EXCEL_MAIN]: `<workbook xmlns="${MAIN_NS}"><sheets></sheets></workbook>`,
  };
  const book = new ExcelBook(
    Object.fromEntries(Object.entries(parts).map(([path, xml]) => [path, strToU8(HEAD + xml)])),
  );
  book.apply([first, ...others].map((name) => ({ op: 'addSheet', name })));
  return book;
}

/** One change an AI makes to an Excel file; places as it reads them. */
export interface ExcelEdit {
  action: 'set' | 'insert_rows' | 'delete_rows' | 'insert_columns' | 'delete_columns' | 'add_sheet';
  sheet: string;
  /** "B3": the first cell to set, or a cell of the first row or column. */
  cell?: string;
  /** Rows of cells, as texts. */
  values?: string[][];
  count?: number;
}

/** Makes the changes of an AI, one after the other. */
export function editExcel(book: ExcelBook, edits: ExcelEdit[]): void {
  for (const { action, sheet, cell, values, count = 1 } of edits) {
    if (action === 'add_sheet') {
      book.apply([{ op: 'addSheet', name: sheet }]);
      if (!values?.length) continue;
    }
    const at = parseRef((cell ?? (action === 'add_sheet' ? 'A1' : '')).trim());
    if (!at) throw new EditError(`${JSON.stringify(cell ?? '')} is no cell: write one like B3`);
    if (action !== 'set' && action !== 'add_sheet') {
      const axis = action.endsWith('rows') ? 'row' : 'col';
      if (!(count >= 1)) throw new EditError('count has to be 1 or more');
      const n = action.startsWith('insert') ? count : -count;
      book.apply([{ op: 'shift', sheet, shift: { axis, at: at[axis], count: n } }]);
      continue;
    }
    if (!values?.length) throw new EditError('there are no values to set');
    book.apply(
      values.flatMap((line, i) =>
        line.map((text, j): ExcelOp => {
          const [row, col] = [at.row + i, at.col + j];
          return {
            op: 'set',
            sheet,
            row,
            col,
            value: String(text ?? ''),
            typed: true,
          };
        }),
      ),
    );
  }
}

/** A new Excel file from rows of texts; the first row of each sheet is its head. */
export function createExcel(sheets: { name: string; rows: string[][] }[]): ExcelBook {
  const book = emptyExcel(sheets.map(({ name }) => name));
  for (const { name, rows } of sheets) {
    if (rows.length > 0)
      editExcel(book, [{ action: 'set', sheet: name, cell: 'A1', values: rows }]);
    book.dressUp(name);
  }
  return book;
}
