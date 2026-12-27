import { columnName, parseRef } from './excel';

/** Rows or columns that are put in or taken out of a sheet. */
export interface Shift {
  axis: 'row' | 'col';
  /** The first one, from 0. */
  at: number;
  /** Below 0: taken out. */
  count: number;
}

const SHEET = `(?:(?:'(?:[^']|'')+'|[\\p{L}_\\[][\\p{L}\\p{N}_.\\[\\]]*)!)`;
const CELL_REF = '\\$?[A-Z]{1,3}\\$?[1-9]\\d{0,6}';
/** Texts, then references, then everything else word by word. */
const TOKENS = new RegExp(
  [
    '"(?:[^"]|"")*"',
    `(?<ref>(?<sheet>${SHEET})?(?<area>${CELL_REF}(?::${CELL_REF})?|\\$?[A-Z]{1,3}:\\$?[A-Z]{1,3}|\\$?\\d+:\\$?\\d+))(?![\\p{L}\\p{N}_(.!])`,
    `${SHEET}?#[A-Z/0!?]+`,
    '\\d+(?:\\.\\d*)?(?:E[+-]?\\d+)?|\\.\\d+(?:E[+-]?\\d+)?',
    '[\\p{L}_\\\\][\\p{L}\\p{N}_.]*(?:\\[(?:[^\\[\\]]|\\[[^\\]]*\\])*\\])?',
    '<=|>=|<>|\\s+|[^]',
  ].join('|'),
  'giu',
);

/** A place in a formula: "$B$2:C9", "B:B" or "2:3". Rows and columns from 0. */
export interface Area {
  sheet?: string;
  top: number;
  left: number;
  bottom: number;
  right: number;
}

const ROW_END = 1_048_575;
const COL_END = 16_383;

interface End {
  col: number | null;
  row: number | null;
  /** With a "$" it does not move when the formula is copied. */
  colFixed: boolean;
  rowFixed: boolean;
}

function parseEnd(text: string): End | null {
  const [, colSign, col, rowSign, row] = /^(\$?)([A-Z]{1,3})?(\$?)(\d{1,7})?$/i.exec(text) ?? [];
  if (!col && !row) return null;
  // Of "$3" the sign was taken for that of a column.
  const at = parseRef(`${col ?? 'A'}${row ?? 1}`);
  if (!at) return null;
  return {
    col: col ? at.col : null,
    row: row ? at.row : null,
    colFixed: col !== undefined && colSign === '$',
    rowFixed: rowSign === '$' || (!col && colSign === '$'),
  };
}

const endText = ({ col, row, colFixed, rowFixed }: End) =>
  (col === null ? '' : `${colFixed ? '$' : ''}${columnName(col)}`) +
  (row === null ? '' : `${rowFixed ? '$' : ''}${row + 1}`);

const unquote = (sheet: string | undefined) =>
  sheet?.slice(0, -1).replace(/^'|'$/g, '').replaceAll("''", "'");

/** Goes over the references of a formula; what `change` gives takes their place. */
function mapRefs(
  formula: string,
  change: (ends: End[], sheet: string | undefined) => End[] | null,
): string {
  return formula.replace(TOKENS, (...args) => {
    const token = args[0] as string;
    const groups = args.at(-1) as Record<string, string | undefined>;
    if (!groups.ref) return token;
    const ends = groups.area!.split(':').map(parseEnd);
    if (ends.some((end) => end === null)) return token;
    const now = change(ends as End[], unquote(groups.sheet));
    return (groups.sheet ?? '') + (now ? now.map(endText).join(':') : '#REF!');
  });
}

/** The formula of a cell as it reads `rows` further down and `cols` further right. */
export function moveFormula(formula: string, rows: number, cols: number): string {
  return mapRefs(formula, (ends) => {
    const moved = ends.map((end) => ({
      ...end,
      col: end.col === null || end.colFixed ? end.col : end.col + cols,
      row: end.row === null || end.rowFixed ? end.row : end.row + rows,
    }));
    const isThere = ({ col, row }: End) =>
      (col === null || (col >= 0 && col <= COL_END)) &&
      (row === null || (row >= 0 && row <= ROW_END));
    return moved.every(isThere) ? moved : null;
  });
}

/** Where a stretch from `from` to `to` is after a change; null when all of it is gone. */
export function shiftSpan(from: number, to: number, { at, count }: Shift): [number, number] | null {
  if (count >= 0) return [from >= at ? from + count : from, to >= at ? to + count : to];
  const end = at - count;
  if (from >= at && to < end) return null;
  const move = (n: number) => (n >= end ? n + count : n);
  return [from >= at && from < end ? at : move(from), to >= at && to < end ? at - 1 : move(to)];
}

/**
 * A formula after rows or columns of `sheet` changed; `home` is the sheet it is in.
 * `hit`: something it refers to was taken out.
 */
export function shiftFormula(
  formula: string,
  home: string | undefined,
  sheet: string,
  shift: Shift,
): { formula: string; hit: boolean } {
  let hit = false;
  const { axis } = shift;
  const now = mapRefs(formula, (ends, name) => {
    if ((name ?? home)?.toLowerCase() !== sheet.toLowerCase()) return ends;
    const first = ends[0]!;
    const last = ends.at(-1)!;
    const [a, b] = [first[axis], last[axis]];
    if (a === null || b === null) return ends;
    const span = shiftSpan(Math.min(a, b), Math.max(a, b), shift);
    if (!span || span[1] - span[0] < Math.abs(b - a)) hit = true;
    if (!span) return null;
    const [low, high] = a <= b ? span : [span[1], span[0]];
    return ends.length === 1
      ? [{ ...first, [axis]: low }]
      : [
          { ...first, [axis]: low },
          { ...last, [axis]: high },
        ];
  });
  return { formula: now, hit };
}

/** "A1:B3 D4", as sheets write places, after a change; null when nothing is left. */
export function shiftPlaces(places: string, shift: Shift): string | null {
  const now = places
    .split(/\s+/)
    .map((place) => shiftFormula(place, 's', 's', shift).formula)
    .filter((place) => !place.includes('#REF!'));
  return now.length > 0 ? now.join(' ') : null;
}

/** An error of Excel, such as #DIV/0!. */
export class CellError {
  constructor(readonly code: string) {}
}

export type Value = number | string | boolean | null | CellError;

/** The formula uses something that is not worked out here. */
export class Unsupported extends Error {}

type Token = { text: string; area?: Area };
type Result = Value | Area;

const isArea = (value: Result): value is Area =>
  typeof value === 'object' && value !== null && !(value instanceof CellError);

export function tokensOf(formula: string): Token[] {
  return Array.from(formula.matchAll(TOKENS)).flatMap((match): Token[] => {
    const [text] = match;
    if (/^\s+$/.test(text)) return [];
    const { ref, sheet, area } = match.groups!;
    if (!ref) return [{ text }];
    const ends = area!.split(':').map(parseEnd);
    const [a, b] = [ends[0], ends.at(-1)];
    if (!a || !b) return [{ text }];
    const side = (key: 'row' | 'col', end: number) => [
      Math.min(a[key] ?? 0, b[key] ?? 0),
      a[key] === null ? end : Math.max(a[key], b[key]!),
    ];
    const [top, bottom] = side('row', ROW_END);
    const [left, right] = side('col', COL_END);
    return [
      {
        text,
        area: {
          sheet: unquote(sheet),
          top: top!,
          left: left!,
          bottom: bottom!,
          right: right!,
        },
      },
    ];
  });
}

/** What a formula can ask about its workbook. */
export interface Cells {
  at(area: Area, row: number, col: number): Value;
  /** What a name such as "Tax" or "Table1[Price]" stands for. */
  name?(text: string): Area | undefined;
  /** The cells of an area that hold something, row by row. */
  each(area: Area): Iterable<{ row: number; col: number; value: Value }>;
}

function toNumber(value: Value): number {
  if (value instanceof CellError) throw value;
  if (value === null) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const text = value.trim();
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return Number(text);
  throw new CellError('#VALUE!');
}

function toText(value: Value): string {
  if (value instanceof CellError) throw value;
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return typeof value === 'number' ? String(Number(value.toPrecision(15))) : value;
}

function toBoolean(value: Value): boolean {
  if (value instanceof CellError) throw value;
  if (typeof value === 'string') {
    if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
    throw new CellError('#VALUE!');
  }
  return Boolean(value);
}

/** Below 0, 0 or above 0. Numbers come before texts, and those before TRUE. */
function compare(a: Value, b: Value): number {
  if (a instanceof CellError) throw a;
  if (b instanceof CellError) throw b;
  const like = (value: Value, other: Value) =>
    value !== null
      ? value
      : typeof other === 'string'
        ? ''
        : typeof other === 'boolean'
          ? false
          : 0;
  const [x, y] = [like(a, b)!, like(b, a)!];
  const rank = (v: unknown) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
  if (rank(x) !== rank(y)) return rank(x) - rank(y);
  if (typeof x === 'string') {
    const [p, q] = [x.toLowerCase(), (y as string).toLowerCase()];
    return p < q ? -1 : p > q ? 1 : 0;
  }
  return Number(x) - Number(y);
}

/** Whether a value meets a condition such as 5, "abc*", ">=10" (SUMIF, COUNTIF). */
function condition(wanted: Value): (value: Value) => boolean {
  if (wanted instanceof CellError) throw wanted;
  const [, sign = '=', rest = ''] = /^(<=|>=|<>|=|<|>)?([^]*)$/.exec(toText(wanted))!;
  const isNumber = rest !== '' && !Number.isNaN(Number(rest));
  if (sign === '=' || sign === '<>') {
    const pattern = new RegExp(
      `^${rest.replace(/~([*?~])|[*?]|[.+^${}()|[\]\\]/g, (all, plain?: string) =>
        plain ? `\\${plain}` : all === '*' ? '[^]*' : all === '?' ? '[^]' : `\\${all}`,
      )}$`,
      'i',
    );
    const equal = (value: Value) => {
      if (value instanceof CellError) return false;
      if (isNumber) return value !== null && value !== '' && Number(value) === Number(rest);
      return pattern.test(toText(value));
    };
    return sign === '=' ? equal : (value) => !equal(value);
  }
  return (value) => {
    if (value === null || value instanceof CellError) return false;
    if (typeof value !== (isNumber ? 'number' : 'string')) return false;
    const by = compare(value, isNumber ? Number(rest) : rest);
    return sign === '<' ? by < 0 : sign === '>' ? by > 0 : sign === '<=' ? by <= 0 : by >= 0;
  };
}

/** 0 where there is no number, as in Excel. */
const extreme = (list: number[], pick: (a: number, b: number) => number) =>
  list.length === 0 ? 0 : list.reduce((a, b) => pick(a, b));

const DAY = 86_400_000;
/** Day 0 of Excel, for every date after February 1900. */
const EPOCH = Date.UTC(1899, 11, 30);
const dateOf = (serial: number) => new Date(EPOCH + Math.floor(serial) * DAY);

function round(value: number, digits: number, way: (n: number) => number): number {
  const scale = 10 ** Math.trunc(digits);
  // 1.005 is a little less than that for the computer, and not for a person.
  const shifted = Number((Math.abs(value) * scale).toPrecision(15));
  return (Math.sign(value) * way(shifted)) / scale;
}

/** Works out one formula. Throws `Unsupported` for what it does not know, never a guess. */
export function evaluate(formula: string, cells: Cells): Value {
  const tokens = tokensOf(formula);
  let at = 0;
  const peek = () => tokens[at]?.text;
  const take = (text: string) => peek() === text && ++at > 0;
  const expect = (text: string) => {
    if (!take(text)) throw new Unsupported(formula);
  };

  const single = (result: Result): Value => {
    if (!isArea(result)) return result;
    if (result.top !== result.bottom || result.left !== result.right) {
      throw new Unsupported('an area as one value');
    }
    return cells.at(result, result.top, result.left);
  };
  /** Errors are values: they go through what is around them. */
  const guarded = (work: () => Value): Value => {
    try {
      return work();
    } catch (error) {
      if (error instanceof CellError) return error;
      throw error;
    }
  };

  function comparison(): Result {
    let left = joined();
    for (;;) {
      const sign = peek();
      if (!sign || !['=', '<>', '<', '>', '<=', '>='].includes(sign)) return left;
      at++;
      const [a, b] = [single(left), single(joined())];
      left = guarded(() => {
        const by = compare(a, b);
        switch (sign) {
          case '=':
            return by === 0;
          case '<>':
            return by !== 0;
          case '<':
            return by < 0;
          case '>':
            return by > 0;
          case '<=':
            return by <= 0;
          default:
            return by >= 0;
        }
      });
    }
  }
  function joined(): Result {
    let left = sum();
    while (take('&')) {
      const [a, b] = [single(left), single(sum())];
      left = guarded(() => toText(a) + toText(b));
    }
    return left;
  }
  function binary(
    next: () => Result,
    ops: Record<string, (a: number, b: number) => number>,
  ): Result {
    let left = next();
    for (;;) {
      const sign = peek();
      if (!sign || !Object.hasOwn(ops, sign)) return left;
      at++;
      const [a, b] = [single(left), single(next())];
      left = guarded(() => {
        const value = ops[sign]!(toNumber(a), toNumber(b));
        return Number.isFinite(value) ? value : new CellError('#NUM!');
      });
    }
  }
  const sum = (): Result => binary(product, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const product = (): Result =>
    binary(power, {
      '*': (a, b) => a * b,
      '/': (a, b) => {
        if (b === 0) throw new CellError('#DIV/0!');
        return a / b;
      },
    });
  const power = (): Result => binary(signed, { '^': (a, b) => a ** b });
  function signed(): Result {
    if (take('+')) return signed();
    if (take('-')) {
      const value = single(signed());
      return guarded(() => -toNumber(value));
    }
    let value = primary();
    while (take('%')) {
      const base = single(value);
      value = guarded(() => toNumber(base) / 100);
    }
    return value;
  }
  function primary(): Result {
    const token = tokens[at++];
    if (!token) throw new Unsupported(formula);
    const { text, area } = token;
    if (area) return area;
    if (text === '(') {
      const value = comparison();
      expect(')');
      return value;
    }
    if (text.startsWith('"')) return text.slice(1, -1).replaceAll('""', '"');
    if (/^[\d.]/.test(text)) return Number(text);
    if (text.includes('#')) return new CellError(text.slice(text.indexOf('#')));
    const name = text.toUpperCase();
    if (peek() === '(') {
      at++;
      return call(name.replace(/^_XLFN\./, ''));
    }
    if (name === 'TRUE' || name === 'FALSE') return name === 'TRUE';
    const named = cells.name?.(text);
    if (named) return named;
    throw new Unsupported(text);
  }

  /** What is between the brackets of a function, each piece worked out when asked for. */
  function pieces(): (() => Result)[] {
    const found: (() => Result)[] = [];
    if (take(')')) return found;
    for (;;) {
      const start = at;
      let depth = 0;
      for (; at < tokens.length; at++) {
        const text = tokens[at]!.text;
        if (depth === 0 && (text === ',' || text === ')')) break;
        if (text === '(' || text === '{') depth++;
        else if (text === ')' || text === '}') depth--;
      }
      const end = at;
      found.push(() => {
        if (start === end) return null;
        const back = at;
        at = start;
        const value = comparison();
        if (at !== end) throw new Unsupported(formula);
        at = back;
        return value;
      });
      if (take(')')) return found;
      expect(',');
    }
  }

  function call(name: string): Result {
    const args = pieces();
    const has = (i: number) => i < args.length;
    const value = (i: number) => single(args[i] ? args[i]() : new CellError('#N/A'));
    const number = (i: number, or = 0) => (has(i) ? toNumber(value(i)) : or);
    const text = (i: number) => toText(value(i));
    const area = (i: number): Area => {
      const result = args[i]?.() ?? null;
      if (!isArea(result)) throw new Unsupported(name);
      return result;
    };
    const flat = (from = 0) =>
      args.slice(from).flatMap((arg): { value: Value; own: boolean }[] => {
        const result = arg();
        return isArea(result)
          ? Array.from(cells.each(result), (cell) => ({ value: cell.value, own: false }))
          : [{ value: result, own: true }];
      });
    /** In an area only numbers count; what is written in the formula has to be one. */
    const numbers = (from = 0) =>
      flat(from).flatMap(({ value: v, own }) => {
        if (v instanceof CellError) throw v;
        return own ? [toNumber(v)] : typeof v === 'number' ? [v] : [];
      });
    const total = (list: number[]) => Number(list.reduce((a, b) => a + b, 0).toPrecision(15));
    const checked = (n: number) => {
      if (!Number.isFinite(n)) throw new CellError('#NUM!');
      return n;
    };
    /** The places in `target` where every pair of area and condition from `from` on holds. */
    const meeting = (target: Area, from: number): Value[] => {
      const pairs: { area: Area; test: (v: Value) => boolean }[] = [];
      for (let i = from; i < args.length; i += 2) {
        pairs.push({ area: area(i), test: condition(value(i + 1)) });
      }
      const [first, ...others] = pairs;
      if (!first) throw new Unsupported(name);
      // An empty cell can meet "<>x", so all places count, not only those that hold something.
      if (first.test(null) && first.area.bottom - first.area.top > 100_000) {
        throw new Unsupported(name);
      }
      const spots = first.test(null)
        ? Array.from({ length: first.area.bottom - first.area.top + 1 }, (_, r) =>
            Array.from({ length: first.area.right - first.area.left + 1 }, (__, c) => ({
              r,
              c,
            })),
          )
            .flat()
            .filter(({ r, c }) =>
              first.test(cells.at(first.area, first.area.top + r, first.area.left + c)),
            )
        : Array.from(cells.each(first.area))
            .filter((cell) => first.test(cell.value))
            .map(({ row, col }) => ({ r: row - first.area.top, c: col - first.area.left }));
      return spots
        .filter(({ r, c }) =>
          others.every((p) => p.test(cells.at(p.area, p.area.top + r, p.area.left + c))),
        )
        .map(({ r, c }) => cells.at(target, target.top + r, target.left + c));
    };
    const onlyNumbers = (values: Value[]) => values.filter((v) => typeof v === 'number');
    const average = (list: number[]) => {
      if (list.length === 0) throw new CellError('#DIV/0!');
      return total(list) / list.length;
    };
    /** The place of a value in one row or column. */
    const find = (wanted: Value, where: Area, near: boolean): number => {
      if (wanted instanceof CellError) throw wanted;
      let found = -1;
      const down = where.left === where.right;
      const test = typeof wanted === 'string' ? condition(wanted.replace(/^(?=[<>=])/, '=')) : null;
      for (const cell of cells.each(where)) {
        const place = down ? cell.row - where.top : cell.col - where.left;
        const { value: v } = cell;
        if (v instanceof CellError || v === null) continue;
        if (near) {
          if (typeof v !== typeof wanted) continue;
          if (compare(v, wanted) > 0) break;
          found = place;
        } else if (test ? typeof v === 'string' && test(v) : compare(v, wanted) === 0) return place;
      }
      if (found < 0) throw new CellError('#N/A');
      return found;
    };
    const date = (i: number) => dateOf(number(i));

    if (name === 'IF') {
      const test = value(0);
      if (test instanceof CellError) return test;
      const pick = guarded(() => toBoolean(test));
      if (pick instanceof CellError) return pick;
      return pick ? value(1) : has(2) ? value(2) : false;
    }
    if (name === 'IFS') {
      for (let i = 0; i < args.length; i += 2) {
        const test = guarded(() => toBoolean(value(i)));
        if (test instanceof CellError) return test;
        if (test) return value(i + 1);
      }
      return new CellError('#N/A');
    }
    if (name === 'IFERROR' || name === 'IFNA') {
      const first = guarded(() => value(0));
      const caught = first instanceof CellError && (name === 'IFERROR' || first.code === '#N/A');
      return caught ? value(1) : first;
    }

    return guarded((): Value => {
      switch (name) {
        case 'SUM':
          return total(numbers());
        case 'AVERAGE':
          return average(numbers());
        case 'MIN':
          return extreme(numbers(), Math.min);
        case 'MAX':
          return extreme(numbers(), Math.max);
        case 'PRODUCT':
          return checked(numbers().reduce((a, b) => a * b, 1));
        case 'MEDIAN': {
          const list = numbers().sort((a, b) => a - b);
          if (list.length === 0) throw new CellError('#NUM!');
          const half = list.length >> 1;
          return list.length % 2 ? list[half]! : (list[half - 1]! + list[half]!) / 2;
        }
        case 'COUNT':
          return flat().filter(({ value: v }) => typeof v === 'number').length;
        case 'COUNTA':
          return flat().filter(({ value: v }) => v !== null).length;
        case 'COUNTBLANK': {
          const where = area(0);
          const all = (where.bottom - where.top + 1) * (where.right - where.left + 1);
          return all - Array.from(cells.each(where)).filter((c) => c.value !== '').length;
        }
        case 'SUMIF':
        case 'AVERAGEIF': {
          const target = has(2) ? area(2) : area(0);
          args.length = 2;
          const list = onlyNumbers(meeting(target, 0));
          return name === 'SUMIF' ? total(list) : average(list);
        }
        case 'COUNTIF':
        case 'COUNTIFS':
          return meeting(area(0), 0).length;
        case 'SUMIFS':
          return total(onlyNumbers(meeting(area(0), 1)));
        case 'AVERAGEIFS':
          return average(onlyNumbers(meeting(area(0), 1)));
        case 'SUMPRODUCT': {
          const areas = args.map((_, i) => area(i));
          const [first, ...others] = areas;
          if (!first) throw new Unsupported(name);
          return total(
            Array.from(cells.each(first), ({ row, col, value: v }) =>
              others.reduce(
                (product_, other) => {
                  const o = cells.at(
                    other,
                    other.top + row - first.top,
                    other.left + col - first.left,
                  );
                  if (o instanceof CellError) throw o;
                  return product_ * (typeof o === 'number' ? o : 0);
                },
                v instanceof CellError ? toNumber(v) : typeof v === 'number' ? v : 0,
              ),
            ),
          );
        }
        case 'ABS':
          return Math.abs(number(0));
        case 'SQRT':
          return checked(Math.sqrt(number(0)));
        case 'POWER':
          return checked(number(0) ** number(1));
        case 'MOD': {
          const by = number(1);
          if (by === 0) throw new CellError('#DIV/0!');
          return number(0) - by * Math.floor(number(0) / by);
        }
        case 'INT':
          return Math.floor(number(0));
        case 'ROUND':
          return round(number(0), number(1), Math.round);
        case 'ROUNDUP':
          return round(number(0), number(1), Math.ceil);
        case 'ROUNDDOWN':
        case 'TRUNC':
          return round(number(0), number(1), Math.floor);
        case 'AND':
          return flat().every(({ value: v }) => v === null || toBoolean(v));
        case 'OR':
          return flat().some(({ value: v }) => v !== null && toBoolean(v));
        case 'NOT':
          return !toBoolean(value(0));
        case 'ISBLANK':
          return value(0) === null;
        case 'ISNUMBER':
          return typeof value(0) === 'number';
        case 'ISTEXT':
          return typeof value(0) === 'string';
        case 'ISERROR':
          return value(0) instanceof CellError;
        case 'LEN':
          return text(0).length;
        case 'LEFT':
          return text(0).slice(0, number(1, 1));
        case 'RIGHT': {
          const count = number(1, 1);
          return count === 0 ? '' : text(0).slice(-count);
        }
        case 'MID':
          return text(0).slice(number(1) - 1, number(1) - 1 + number(2));
        case 'UPPER':
          return text(0).toUpperCase();
        case 'LOWER':
          return text(0).toLowerCase();
        case 'TRIM':
          return text(0).trim().replace(/ +/g, ' ');
        case 'VALUE':
          return toNumber(value(0));
        case 'CONCAT':
        case 'CONCATENATE':
          return flat()
            .map(({ value: v }) => toText(v))
            .join('');
        case 'TEXTJOIN': {
          const skip = toBoolean(value(1));
          const list = flat(2).map(({ value: v }) => toText(v));
          return list.filter((v) => !skip || v !== '').join(text(0));
        }
        case 'DATE':
          return (Date.UTC(number(0), number(1) - 1, number(2)) - EPOCH) / DAY;
        case 'YEAR':
          return date(0).getUTCFullYear();
        case 'MONTH':
          return date(0).getUTCMonth() + 1;
        case 'DAY':
          return date(0).getUTCDate();
        case 'WEEKDAY': {
          const day = date(0).getUTCDay();
          const kind = number(1, 1);
          if (kind !== 1 && kind !== 2) throw new Unsupported(name);
          return kind === 1 ? day + 1 : day || 7;
        }
        case 'TODAY': {
          const now = new Date();
          return (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - EPOCH) / DAY;
        }
        case 'VLOOKUP':
        case 'HLOOKUP': {
          const table = area(1);
          const down = name === 'VLOOKUP';
          const first = down ? { ...table, right: table.left } : { ...table, bottom: table.top };
          const place = find(value(0), first, !has(3) || toBoolean(value(3)));
          const other = number(2) - 1;
          if (other < 0) throw new CellError('#VALUE!');
          if (other > (down ? table.right - table.left : table.bottom - table.top)) {
            throw new CellError('#REF!');
          }
          return down
            ? cells.at(table, table.top + place, table.left + other)
            : cells.at(table, table.top + other, table.left + place);
        }
        case 'MATCH': {
          const kind = number(2, 1);
          if (kind < 0) throw new Unsupported(name);
          return find(value(0), area(1), kind > 0) + 1;
        }
        case 'INDEX': {
          const where = area(0);
          const flatRow = where.top === where.bottom && !has(2);
          const row = flatRow ? 1 : number(1);
          const col = flatRow ? number(1) : number(2, 1);
          if (row < 1 || col < 1) throw new Unsupported(name);
          if (row > where.bottom - where.top + 1 || col > where.right - where.left + 1) {
            throw new CellError('#REF!');
          }
          return cells.at(where, where.top + row - 1, where.left + col - 1);
        }
        default:
          throw new Unsupported(name);
      }
    });
  }

  const result = guarded(() => single(comparison()));
  if (at !== tokens.length && !(result instanceof CellError)) throw new Unsupported(formula);
  // An empty cell that is shown by a formula is a 0.
  return result ?? 0;
}
