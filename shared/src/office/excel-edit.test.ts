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

describe('what files of other programs and long sheets hold', () => {
  const sheetOf = (cells: string, more = ''): Parts => {
    const parts = createExcel([{ name: 'S', rows: [] }]).save();
    parts['xl/worksheets/sheet1.xml'] = strToU8(
      `<worksheet xmlns="x"><sheetData>${cells}</sheetData>${more}</worksheet>`,
    );
    return parts;
  };
  const set = (book: ExcelBook, cell: string, ...values: string[][]) =>
    editExcel(book, [{ action: 'set', sheet: 'S', cell, values }]);

  it('works out MIN and MAX of nothing as 0', () => {
    const book = createExcel([{ name: 'S', rows: [['=MAX(B1:B9)', '', '=MIN(B1:B9)']] }]);
    expect(cellsOf(book, 'S')).toEqual({ A1: '0', C1: '0' });
    expect(xmlOf(again(book), 'xl/worksheets/sheet1.xml')).not.toContain('Infinity');
  });

  it('follows a running balance from a cell far away', () => {
    const n = 10_000;
    const rows = Array.from({ length: n }, (_, i) => [
      '1',
      i === 0 ? '=A1' : `=B${i}+A${i + 1}`,
      ...(i === 0 ? [`=B${n}`] : []),
    ]);
    const book = createExcel([{ name: 'S', rows }]);
    set(book, 'A1', ['101']);
    const text = (row: number, col: number) =>
      book.view('S', { rows: n, cols: 9 }).rows[row]!.cells.find((c) => c.col === col)!.text;
    expect([text(0, 2), text(n - 1, 1), text(5_000, 1)]).toEqual(['10100', '10100', '5101']);
  });

  it('changes formulas as LibreOffice writes them', () => {
    const book = new ExcelBook(
      sheetOf(
        '<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f aca="false">A1*2</f><v>2</v></c><c r="C1"><f ca="1">A1+1</f><v>2</v></c></row>',
      ),
    );
    set(book, 'A1', ['5']);
    expect(cellsOf(book, 'S')).toEqual({ A1: '5', B1: '10', C1: '6' });
    set(book, 'B1', ['=A1*3']);
    expect(cellsOf(book, 'S').B1).toBe('15');
  });

  it('keeps a data table', () => {
    const table = '<f t="dataTable" ref="A1:A2" dt2D="0" dtr="0" r1="C1"/>';
    const book = new ExcelBook(sheetOf(`<row r="1"><c r="A1">${table}<v>3</v></c></row>`));
    set(book, 'D1', ['x']);
    expect(xmlOf(again(book), 'xl/worksheets/sheet1.xml')).toContain(`${table}<v>3</v>`);
    expect(() => set(book, 'A1', ['1'])).toThrow();
    expect(() => editExcel(book, [{ action: 'insert_rows', sheet: 'S', cell: 'A1' }])).toThrow(
      'data table',
    );
  });

  it('reads a date below dates as one, row after row', () => {
    const parts = sheetOf('<row r="1"><c r="A1" s="2"><v>46000</v></c></row>');
    parts['xl/styles.xml'] = strToU8(
      xmlOf(parts, 'xl/styles.xml').replace(
        '</cellXfs>',
        '<xf numFmtId="14" fontId="0"/></cellXfs>',
      ),
    );
    const book = new ExcelBook(parts);
    set(book, 'A2', ['2026-01-15'], ['2026-01-16']);
    const { rows } = book.view('S', ALL);
    expect(rows.map(({ cells }) => cells[0]!.value)).toEqual([46000, 46037, 46038]);

    parts['xl/workbook.xml'] = strToU8(
      xmlOf(parts, 'xl/workbook.xml').replace('<sheets>', '<workbookPr date1904="1"/><sheets>'),
    );
    const mac = new ExcelBook(parts);
    set(mac, 'A2', ['2026-01-15'], ['=YEAR(A2)']);
    expect(cellsOf(mac, 'S')).toMatchObject({ A2: '2026-01-15', A3: '?' });
  });

  it('adds rows and columns to a very long sheet', () => {
    const cells = Array.from(
      { length: 150_000 },
      (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>1</v></c></row>`,
    ).join('');
    const book = new ExcelBook(sheetOf(cells));
    book.apply([
      { op: 'shift', sheet: 'S', shift: { axis: 'row', at: 0, count: 1 } },
      { op: 'shift', sheet: 'S', shift: { axis: 'col', at: 0, count: 1 } },
    ]);
    expect(cellsOf(book, 'S')).toMatchObject({ B2: '1' });
  });

  it('leaves no joined cell of one cell', () => {
    const book = new ExcelBook(
      sheetOf(
        '<row r="1"><c r="A1"><v>1</v></c></row>',
        '<mergeCells count="2"><mergeCell ref="A1:A2"/><mergeCell ref="C1:D2"/></mergeCells>',
      ),
    );
    editExcel(book, [{ action: 'delete_rows', sheet: 'S', cell: 'A2' }]);
    const xml = xmlOf(again(book), 'xl/worksheets/sheet1.xml');
    expect(xml.match(/<mergeCell [^>]*>/g)).toEqual(['<mergeCell ref="C1:D1"/>']);
  });

  it('gives an AI the used columns of a very wide sheet', () => {
    const parts = sheetOf(
      '<row r="1"><c r="A1"><v>7</v></c><c r="XFD1"><v>8</v></c></row><row r="2"><c r="B2"><v>9</v></c></row>',
    );
    expect(excelText(parts, 1_000)).toContain('\tA\tB\tXFD\n1\t7\t\t8\n2\t\t9');
  });
});
