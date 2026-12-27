import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { columnName, excelText, parseRef, readExcel } from './excel';
import { OFFICE_LIMITS, officeFormat, unpack, type Parts } from './package';
import { readWord, wordText } from './word';

// Written by Word and Excel themselves.
const file = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const word = (body: string, more: Record<string, string> = {}): Parts =>
  Object.fromEntries(
    Object.entries({
      'word/document.xml': `<w:document ${W}><w:body>${body}</w:body></w:document>`,
      ...more,
    }).map(([path, xml]) => [path, strToU8(xml)]),
  );
const p = (text: string, props = '') =>
  `<w:p><w:pPr>${props}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;

const excel = (sheet: string, more: Record<string, string> = {}): Parts =>
  Object.fromEntries(
    Object.entries({
      'xl/workbook.xml':
        '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/sharedStrings.xml"/><Relationship Id="rId3" Target="styles.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
      ...more,
    }).map(([path, xml]) => [path, strToU8(xml)]),
  );
const cellsOf = (parts: Parts) => {
  const book = readExcel(parts);
  return book.read(book.sheets[0]!).rows.flatMap((row) => row.cells);
};

describe('officeFormat', () => {
  it('goes by what is in the file', () => {
    expect(officeFormat(file('contract.docx'))).toBe('docx');
    expect(officeFormat(file('sales.xlsx'))).toBe('xlsx');
    expect(officeFormat(zipSync({ 'a.txt': strToU8('a') }))).toBeNull();
    expect(officeFormat(strToU8('PK\x03\x04 no zip'))).toBeNull();
    expect(officeFormat(strToU8('word'))).toBeNull();
  });
});

describe('unpack', () => {
  it('refuses a file that unpacks to too much, or that is broken', () => {
    const big = new Uint8Array(OFFICE_LIMITS.bytes / 2 + 1);
    expect(() => unpack(zipSync({ a: big, b: big }))).toThrow('too large');
    const many = Object.fromEntries(
      Array.from({ length: OFFICE_LIMITS.parts + 1 }, (_, i) => [`p${i}`, new Uint8Array(1)]),
    );
    expect(() => unpack(zipSync(many))).toThrow('too large');
    expect(() => unpack(file('contract.docx').slice(0, 9_000))).toThrow('not a whole zip');
  });
});

describe('Word', () => {
  it('reads headings, marks, lists, tables and pictures of a real file', () => {
    expect(wordText(unpack(file('contract.docx')))).toBe(
      [
        '# Hợp đồng thuê nhà\n',
        '# 1. Các bên\n',
        'Bên A: **Nguyễn Văn An**, sinh năm 1980, *chủ nhà*.\n',
        '# 2. Điều khoản\n',
        '- Thuê 12 tháng\n- Đặt cọc 2 tháng\n1. Trả tiền ngày 5\n2. Không nuôi chó\n',
        '| Khoản | Số tiền | Ghi chú |\n| --- | --- | --- |\n| Tiền nhà | 8.000.000 | Mỗi tháng |\n| Điện | 3.500 | Mỗi số |\n',
        '[image]\n',
        'Ký tên cuối trang.',
      ].join('\n'),
    );
  });

  it('leaves out deleted and hidden text and keeps inserted text, links and fields', () => {
    const body = `<w:p><w:del><w:r><w:delText>old</w:delText></w:r></w:del><w:ins><w:r><w:t>new</w:t></w:r></w:ins><w:hyperlink><w:r><w:t> link</w:t></w:r></w:hyperlink><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:sdt><w:sdtContent><w:r><w:t> box</w:t></w:r></w:sdtContent></w:sdt></w:p>`;
    expect(wordText(word(body))).toBe('new link box');
  });

  it('numbers lists on several levels as Word does', () => {
    const lvl = (n: number, format: string, text: string) =>
      `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl>`;
    const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0">${lvl(0, 'upperRoman', '%1.')}${lvl(1, 'lowerLetter', '%1.%2)')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
    const item = (level: number) =>
      p('x', `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr>`);
    const blocks = readWord(
      word([0, 1, 1, 0, 1].map(item).join(''), { 'word/numbering.xml': numbering }),
    );
    expect(blocks.map((b) => b.type === 'paragraph' && b.list?.label)).toEqual([
      'I.',
      'I.a)',
      'I.b)',
      'II.',
      'II.a)',
    ]);
  });

  it('finds headings through the styles they are based on, also in a loop', () => {
    const styles = `<w:styles ${W}><w:style w:styleId="H"><w:name w:val="heading 2"/></w:style><w:style w:styleId="Mine"><w:name w:val="Mine"/><w:basedOn w:val="H"/></w:style><w:style w:styleId="L"><w:name w:val="L"/><w:basedOn w:val="L"/></w:style></w:styles>`;
    const parts = word(p('a', '<w:pStyle w:val="Mine"/>') + p('b', '<w:pStyle w:val="L"/>'), {
      'word/styles.xml': styles,
    });
    expect(wordText(parts)).toBe('## a\n\nb');
  });

  it('says that XML is broken instead of guessing', () => {
    expect(() => wordText(word('<w:p>'))).toThrow('broken XML');
    expect(() => wordText({})).toThrow('no document');
  });
});

describe('Excel', () => {
  it('reads values as shown, formulas, hidden sheets and dates of a real file', () => {
    const text = excelText(unpack(file('sales.xlsx')), 40_000);
    expect(text).toContain('## Sheet "Doanh thu" (A1:E13, has charts');
    expect(text).toContain('\n3\t12/12/2025\tTrà số 3\t3\t12,500.50\t37,501.50 {=C3*D3}\n');
    expect(text).toContain('\n13\t\tTổng\t0.9% {=E13/100000000}\t\t937,537.50 {=SUM(E3:E12)}\n');
    expect(text).toContain("937,537.50 {='Doanh thu'!E13}\n2\tDòng 1 Dòng 2\tTRUE");
    expect(text).toContain('#DIV/0! {=1/0}');
    expect(text).toContain('## Sheet "An" (A1:A1, hidden)');
  });

  it('reads every kind of cell', () => {
    const parts = excel(
      '<row r="2"><c r="B2" t="s"><v>1</v></c><c r="C2" t="inlineStr"><is><r><t>a &amp; </t></r><r><t>b</t></r></is></c><c r="D2" t="b"><v>0</v></c><c t="str"><f>A1&amp;"x"</f><v>x</v></c><c r="H2" s="1"><v>5</v></c><c r="I2"/></row>',
      {
        'xl/sharedStrings.xml':
          '<sst><si/><si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si></sst>',
        'xl/styles.xml':
          '<styleSheet><fonts><font/><font><b/></font></fonts><cellXfs><xf numFmtId="0" fontId="0"/><xf numFmtId="0" fontId="1"/></cellXfs></styleSheet>',
      },
    );
    expect(cellsOf(parts)).toEqual([
      { col: 1, text: '東京', value: '東京' },
      { col: 2, text: 'a & b', value: 'a & b' },
      { col: 3, text: 'FALSE', value: false },
      { col: 4, text: 'x', value: 'x', formula: 'A1&"x"' },
      { col: 7, text: '5', value: 5, bold: true },
    ]);
  });

  it('reads only as much as asked and says so', () => {
    const row = (n: number) =>
      `<row r="${n}"><c r="A${n}"><v>1</v></c><c r="C${n}"><v>2</v></c></row>`;
    const book = readExcel(excel(row(1) + row(2) + row(3)));
    const some = book.read(book.sheets[0]!, { rows: 2, cols: 2 });
    expect(some).toMatchObject({ rowCount: 2, colCount: 1, cut: true });
    expect(book.read(book.sheets[0]!).cut).toBe(false);
  });

  it('is empty text when no sheet has anything', () => {
    expect(excelText(excel('<row r="1"/>'), 100)).toBe('');
  });

  it('knows columns by their letters', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(parseRef('$AA$10')).toEqual({ col: 26, row: 9 });
    expect(parseRef('XFE1')).toBeNull();
    expect(parseRef('A0')).toBeNull();
  });
});
