import { readFileSync } from 'node:fs';
import { strFromU8, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { excelText, readExcel, sheetText } from './excel';
import { createExcel, editExcel, ExcelBook, parseInput } from './excel-edit';
import { pack, unpack, type Parts } from './package';

const ALL = { rows: 1_000, cols: 100 };
const sales = () =>
  unpack(new Uint8Array(readFileSync(new URL('./fixtures/sales.xlsx', import.meta.url))));
const again = (book: ExcelBook) => unpack(pack(book.save()));
const xmlOf = (parts: Parts, path: string) => strFromU8(parts[path]!);
const cellsOf = (book: ExcelBook, sheet: string) =>
  Object.fromEntries(
    book
      .view(sheet, ALL)
      .rows.flatMap(({ row, cells }) =>
        cells.map((c) => [
          `${String.fromCharCode(65 + c.col)}${row + 1}`,
          c.unknown ? '?' : c.text,
        ]),
      ),
  );

describe('ExcelBook on a file of Excel', () => {
  it('shows what the reader shows', () => {
    const parts = sales();
    const book = new ExcelBook(parts);
    const read = readExcel(parts);
    for (const info of read.sheets) expect(book.view(info.name, ALL)).toEqual(read.read(info, ALL));
    expect(book.save()).toEqual(parts);
  });

  it('works out what depends on a changed cell, on other sheets too', () => {
    const book = new ExcelBook(sales());
    editExcel(book, [{ action: 'set', sheet: 'doanh thu', cell: 'C3', values: [['100']] }]);
    const parts = again(book);
    const text = excelText(parts, 40_000);
    expect(text).toContain('\t100\t12,500.50\t1,250,050.00 {=C3*D3}');
    expect(text).toContain('2,150,086.00 {=SUM(E3:E12)}');
    expect(text).toContain("2,150,086.00 {='Doanh thu'!E13}");
    // What does not depend on it is not worked out again.
    expect(xmlOf(parts, 'xl/worksheets/sheet2.xml')).toContain('#DIV/0!');
    // Excel does it all once more, and the chart is as it was.
    expect(xmlOf(parts, 'xl/workbook.xml')).toContain('fullCalcOnLoad="1"');
    expect(Object.keys(parts).some((p) => p.includes('calcChain'))).toBe(false);
    expect(xmlOf(parts, '[Content_Types].xml')).not.toContain('calcChain');
    expect(parts['xl/charts/chart1.xml']).toEqual(sales()['xl/charts/chart1.xml']);
  });

  it('moves formulas, joined cells, rules and charts along with rows', () => {
    const book = new ExcelBook(sales());
    editExcel(book, [
      { action: 'insert_rows', sheet: 'Doanh thu', cell: 'A5', count: 2 },
      {
        action: 'set',
        sheet: 'Doanh thu',
        cell: 'A5',
        values: [['27/12/2026', 'Mới', '2', '10', '=C5*D5']],
      },
    ]);
    const cells = cellsOf(book, 'Doanh thu');
    expect(cells).toMatchObject({ A5: '27/12/2026', E5: '20.00', B15: 'Tổng', E15: '937,557.50' });
    expect(cellsOf(book, 'Tổng hợp').B1).toBe('937,557.50');
    const parts = again(book);
    expect(excelText(parts, 40_000)).toContain('{=SUM(E3:E14)}');
    expect(xmlOf(parts, 'xl/worksheets/sheet1.xml')).toContain('sqref="E3:E14"');
    expect(xmlOf(parts, 'xl/worksheets/sheet1.xml')).toContain('<mergeCell ref="A1:E1"/>');
    expect(xmlOf(parts, 'xl/charts/chart1.xml')).toContain("'Doanh thu'!$C$3:$C$14");
  });

  it('takes rows and columns out', () => {
    const book = new ExcelBook(sales());
    editExcel(book, [{ action: 'delete_rows', sheet: 'Doanh thu', cell: 'A3', count: 9 }]);
    expect(cellsOf(book, 'Doanh thu')).toMatchObject({ B3: 'Trà số 12', E4: '150,006.00' });
    editExcel(book, [{ action: 'delete_columns', sheet: 'Doanh thu', cell: 'D1' }]);
    const parts = again(book);
    expect(excelText(parts, 40_000)).toContain('#REF! {=C3*#REF!}');
    expect(xmlOf(parts, 'xl/worksheets/sheet1.xml')).toContain('<mergeCell ref="A1:D1"/>');
    expect(xmlOf(parts, 'xl/worksheets/sheet1.xml')).toContain('<col min="4" max="4" width="10.14');
  });

  it('refuses what would be lost or break the file', () => {
    const book = new ExcelBook(sales());
    const edit =
      (cell: string, sheet = 'Doanh thu') =>
      () =>
        editExcel(book, [{ action: 'set', sheet, cell, values: [['x']] }]);
    expect(edit('B1')).toThrow('change A1');
    expect(edit('A1', 'Nope')).toThrow('there are "Doanh thu", "Tổng hợp", "An"');
    expect(edit('3B')).toThrow('is no cell');
    expect(() => book.apply([{ op: 'addSheet', name: 'an' }])).toThrow('already');
    expect(() => book.apply([{ op: 'addSheet', name: 'a/b' }])).toThrow('31 characters');
  });

  it('gives back what was typed', () => {
    const book = new ExcelBook(sales());
    expect(book.input('Doanh thu', 2, 0)).toBe('12/12/2025');
    expect(book.input('Doanh thu', 2, 3)).toBe('12500.5');
    expect(book.input('Doanh thu', 3, 4)).toBe('=C4*D4');
    expect(book.typed('Doanh thu', 2, 0, '13/12/2025')).toBe(46_004);
  });
});

describe('a new file', () => {
  it('is made from rows of texts', () => {
    const book = createExcel([
      {
        name: 'Chi tiêu',
        rows: [
          ['Khoản', 'Tiền'],
          ['Nhà & <điện>', '3000'],
          ['Ăn', '2000.5'],
          ['Tổng', '=SUM(B2:B3)'],
        ],
      },
      { name: 'Khác', rows: [["=B1+'Chi tiêu'!B4", '007']] },
    ]);
    const parts = again(book);
    expect(excelText(parts, 1_000)).toBe(
      '## Sheet "Chi tiêu" (A1:B4)\n\tA\tB\n1\tKhoản\tTiền\n2\tNhà & <điện>\t3000\n3\tĂn\t2000.5\n4\tTổng\t5000.5 {=SUM(B2:B3)}\n\n## Sheet "Khác" (A1:B1)\n\tA\tB\n1\t5007.5 {=B1+\'Chi tiêu\'!B4}\t007\n',
    );
    expect(sheetText(parts, 'chi tiêu', 3, 10)).toContain('[read on from row 4]');
    expect(book.view('Chi tiêu', ALL).rows[0]!.cells[0]!.bold).toBe(true);
  });

  const one = (rows: string[][]) => cellsOf(createExcel([{ name: 'S', rows }]), 'S');

  it('has no result where it does not know one, and none that rests on it', () => {
    expect(one([['=XLOOKUP(1,B1,C1)', '=A1+1', '=IFERROR(A1,0)', '=A2', '=E1', '=1/0']])).toEqual({
      A1: '?',
      B1: '?',
      C1: '?',
      D1: '0',
      E1: '?',
      F1: '#DIV/0!',
    });
  });

  it('follows a long chain of formulas', () => {
    const rows = Array.from({ length: 5_000 }, (_, i) => [i === 0 ? '1' : `=A${i}+1`]);
    const book = createExcel([{ name: 'S', rows }]);
    expect(book.view('S', { rows: 5_000, cols: 1 }).rows.at(-1)!.cells[0]!.text).toBe('5000');
  });
});

describe('tables and names', () => {
  const withTable = (): Parts => {
    const parts = createExcel([
      {
        name: 'S',
        rows: [
          ['Tên', 'Giá'],
          ['a', '1'],
          ['b', '2'],
          ['', ''],
          ['', '', '=0'],
        ],
      },
    ]).save();
    const text = strToU8(
      '<table xmlns="x" id="1" name="T" displayName="T" ref="A1:B3"><autoFilter ref="A1:B3"/><tableColumns count="2"><tableColumn id="1" name="Tên"/><tableColumn id="2" name="Giá"/></tableColumns></table>',
    );
    const book = xmlOf(parts, 'xl/workbook.xml').replace(
      '</sheets>',
      '</sheets><definedNames><definedName name="Thue">S!$B$2</definedName></definedNames>',
    );
    return {
      ...parts,
      'xl/workbook.xml': strToU8(book),
      'xl/tables/table1.xml': text,
      'xl/worksheets/_rels/sheet1.xml.rels': strToU8(
        '<Relationships><Relationship Id="r1" Target="../tables/table1.xml"/></Relationships>',
      ),
    };
  };

  it('understands both and keeps them right', () => {
    const book = new ExcelBook(withTable());
    editExcel(book, [
      { action: 'set', sheet: 'S', cell: 'D1', values: [['=SUM(T[Giá])*Thue']] },
      { action: 'set', sheet: 'S', cell: 'B2', values: [['10']] },
    ]);
    expect(cellsOf(book, 'S').D1).toBe('120');
    editExcel(book, [
      { action: 'insert_rows', sheet: 'S', cell: 'A3' },
      { action: 'set', sheet: 'S', cell: 'B1', values: [['Giá mới']] },
    ]);
    const parts = book.save();
    expect(xmlOf(parts, 'xl/tables/table1.xml')).toContain('ref="A1:B4"><autoFilter ref="A1:B4"');
    expect(xmlOf(parts, 'xl/tables/table1.xml')).toContain('name="Giá mới"');
    const edit = (action: 'delete_columns' | 'delete_rows' | 'set', cell: string) => () =>
      editExcel(book, [{ action, sheet: 'S', cell, values: [['Tên']] }]);
    expect(edit('delete_columns', 'B1')).toThrow('through a table');
    expect(edit('delete_rows', 'A1')).toThrow('through a table');
    expect(edit('set', 'B1')).toThrow('text of its own');
  });
});

describe('parseInput', () => {
  it.each([
    ['12.5', 12.5],
    ['-3', -3],
    ['50%', 0.5],
    ['0912345678', '0912345678'],
    ["'12", '12'],
    ['true', true],
    ['=A1', '=A1'],
    ['=', '='],
    [' ', null],
    ['1.234,5', '1.234,5'],
    ['12,500.5', 12_500.5],
    ['1,5', '1,5'],
    ['27/12/2026', '27/12/2026'],
  ])('%s', (typed, value) => expect(parseInput(typed)).toBe(value));

  it('reads dates where the cell shows dates', () => {
    expect(parseInput('27/12/2026', 'dd/mm/yyyy')).toBe(46_383);
    expect(parseInput('12/27/2026', 'mm/dd/yyyy')).toBe(46_383);
    expect(parseInput('2026-12-27', 'yyyy-mm-dd')).toBe(46_383);
    expect(parseInput('31/02/2026', 'dd/mm/yyyy')).toBe('31/02/2026');
  });
});
