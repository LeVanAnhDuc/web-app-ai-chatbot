import { describe, expect, it } from 'vitest';
import { parseRef } from './excel';
import {
  CellError,
  evaluate,
  moveFormula,
  shiftFormula,
  shiftPlaces,
  Unsupported,
  type Cells,
  type Value,
} from './formula';

const grid = (values: Record<string, Value>): Cells => {
  const all = Object.entries(values)
    .map(([ref, value]) => ({ ...parseRef(ref)!, value }))
    .sort((a, b) => a.row - b.row || a.col - b.col);
  return {
    at: (_, row, col) => all.find((c) => c.row === row && c.col === col)?.value ?? null,
    each: ({ top, left, bottom, right }) =>
      all.filter((c) => c.row >= top && c.row <= bottom && c.col >= left && c.col <= right),
  };
};
const cells = grid({
  A1: 1,
  A2: 2,
  A3: 3,
  A4: 'x',
  A5: true,
  B1: 10,
  B2: 20,
  B3: 30,
  C1: 'Trà',
  C2: 'Cà phê',
  C3: 'trà',
  D1: new CellError('#DIV/0!'),
});
const value = (formula: string) => {
  const result = evaluate(formula, cells);
  return result instanceof CellError ? result.code : result;
};

describe('evaluate', () => {
  it.each([
    ['1+2*3^2', 19],
    ['-2^2', 4],
    ['(1+2)*50%', 1.5],
    ['"a"&1&TRUE', 'a1TRUE'],
    ['"it""s"', 'it"s'],
    ['A1=1', true],
    ['"A"="a"', true],
    ['SUM(A1:A5,4)', 10],
    ['SUM(A:A)', 6],
    ['AVERAGE(B1:B3)/COUNT(A1:A5)', 20 / 3],
    ['MAX(B1:B3)-MIN(B1:B3)', 20],
    ['COUNTA(A1:A9)', 5],
    ['IF(A1>5,"big",IF(A2=2,"two","none"))', 'two'],
    ['IF(TRUE,1,D1)', 1],
    ['IFERROR(1/0,"none")', 'none'],
    ['1/0', '#DIV/0!'],
    ['SUM(A1,D1)', '#DIV/0!'],
    ['A4+1', '#VALUE!'],
    ['ROUND(1.005,2)', 1.01],
    ['ROUNDUP(-1.21,1)', -1.3],
    ['SUMIF(C1:C3,"trà",B1:B3)', 40],
    ['SUMIF(B1:B3,">=20")', 50],
    ['COUNTIF(C1:C3,"*ph*")', 1],
    ['COUNTIF(C1:C5,"<>trà")', 3],
    ['SUMIFS(B1:B3,A1:A3,">1",C1:C3,"trà")', 30],
    ['SUMPRODUCT(A1:A3,B1:B3)', 140],
    ['VLOOKUP(2,A1:C3,3,FALSE)', 'Cà phê'],
    ['VLOOKUP(9,A1:C3,2,FALSE)', '#N/A'],
    ['VLOOKUP(2.5,A1:B3,2)', 20],
    ['INDEX(B1:B3,MATCH("cà phê",C1:C3,0))', 20],
    ['YEAR(DATE(2026,12,27))*100+MONTH(46383)', 202612],
    ['TEXTJOIN(", ",TRUE,C1:C2)', 'Trà, Cà phê'],
    ['#REF!+1', '#REF!'],
    ['Z99', 0],
  ])('%s', (formula, expected) => {
    expect(value(formula)).toEqual(
      typeof expected === 'number' ? expect.closeTo(expected, 9) : expected,
    );
  });

  it.each(['XLOOKUP(1,A1:A3,B1:B3)', 'Table1[Sum]', 'myName*2', 'A1:A3*2', '{1,2}', '1 2'])(
    'does not guess at %s',
    (formula) => {
      expect(() => evaluate(formula, cells)).toThrow(Unsupported);
    },
  );
});

describe('formulas that move', () => {
  it('copies one to another cell', () => {
    expect(moveFormula('A1+$B$2+C$3*LOG10(D4)&"A1"', 2, 1)).toBe('B3+$B$2+D$3*LOG10(E6)&"A1"');
    expect(moveFormula("SUM('Tờ 1'!A1:A9,B:B)", 1, 1)).toBe("SUM('Tờ 1'!B2:B10,C:C)");
    expect(moveFormula('A1', -1, 0)).toBe('#REF!');
  });

  const shift = (formula: string, at: number, count: number, axis: 'row' | 'col' = 'row') =>
    shiftFormula(formula, 'S', 'S', { axis, at, count });

  it('follows rows and columns', () => {
    expect(shift('SUM(A1:A3)+A5+Other!A5', 1, 2).formula).toBe('SUM(A1:A5)+A7+Other!A5');
    expect(shift('SUM(A1:A3)+A5+1:1', 1, -1)).toEqual({ formula: 'SUM(A1:A2)+A4+1:1', hit: true });
    expect(shift('A2*2', 1, -1)).toEqual({ formula: '#REF!*2', hit: true });
    expect(shift('$B$1+C1', 1, 1, 'col')).toEqual({ formula: '$C$1+D1', hit: false });
    expect(shift('B:C', 1, 1, 'col').formula).toBe('C:D');
    expect(shift('A:A', 0, 1).formula).toBe('A:A');
    expect(shiftFormula("'S'!A2", 'Other', 'S', { axis: 'row', at: 0, count: 1 }).formula).toBe(
      "'S'!A3",
    );
  });

  it('follows the places a sheet writes', () => {
    expect(shiftPlaces('A1:B2 D4', { axis: 'row', at: 3, count: -1 })).toBe('A1:B2');
    expect(shiftPlaces('D4', { axis: 'row', at: 3, count: -1 })).toBeNull();
  });
});
