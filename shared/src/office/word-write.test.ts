import { readFileSync } from 'node:fs';
import { strFromU8, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { pack, unpack, type Parts } from './package';
import { listLabels, readWord, wordOutline, wordText, type Block, type Table } from './word';
import { editWord, emptyWord, parseMarkdown } from './word-edit';
import { writeWord } from './word-write';

const contract = () =>
  unpack(new Uint8Array(readFileSync(new URL('./fixtures/contract.docx', import.meta.url))));
const body = (parts: Parts) =>
  /<w:body>([^]*)<\/w:body>/.exec(strFromU8(parts['word/document.xml']!))![1]!;
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const word = (inner: string): Parts => ({
  ...emptyWord(),
  'word/document.xml': strToU8(`<w:document ${W}><w:body>${inner}</w:body></w:document>`),
});

describe('writeWord', () => {
  it('leaves a file as it is when nothing changed', () => {
    const parts = contract();
    const { parts: written, losses } = writeWord(parts, readWord(parts));
    expect(body(written)).toBe(body(parts));
    expect(losses).toEqual([]);
    for (const [path, bytes] of Object.entries(parts)) {
      if (path !== 'word/document.xml') expect(written[path], path).toBe(bytes);
    }
  });

  it('changes only what was asked for, by the numbers an AI is given', () => {
    const parts = contract();
    expect(wordOutline(parts, 9, 1_000)).toContain('[9] | Khoản | Số tiền | Ghi chú |');
    const { parts: written } = writeWord(
      parts,
      editWord(readWord(parts), [
        { action: 'replace', block: 3, text: 'Bên A: **Trần Bình**, sinh năm 1980, *chủ nhà*.' },
        { action: 'insert_after', block: 6, text: '- Trả nhà nguyên trạng\n- Không cho thuê lại' },
        { action: 'delete', block: 8 },
        {
          action: 'replace',
          block: 9,
          text: '| Khoản | Số tiền | Ghi chú |\n|---|---|---|\n| Tiền nhà | 9.000.000 | Mỗi tháng |\n| Điện | 3.500 | Mỗi số |\n| Nước | 20.000 | Mỗi khối |',
        },
      ]),
    );
    const again = unpack(pack(written));
    expect(wordText(again)).toBe(
      wordText(parts)
        .replace('Nguyễn Văn An', 'Trần Bình')
        .replace('cọc 2 tháng\n', 'cọc 2 tháng\n- Trả nhà nguyên trạng\n- Không cho thuê lại\n')
        .replace('\n2. Không nuôi chó', '')
        .replace('8.000.000', '9.000.000')
        .replace('| Mỗi số |', '| Mỗi số |\n| Nước | 20.000 | Mỗi khối |'),
    );
    // The new items are in the list that was there, and the picture is untouched.
    expect(body(again).match(/<w:numId w:val="1"\/>/g)).toHaveLength(4);
    expect(body(again)).toContain('<w:drawing>');
  });

  const run = (text: string, props = '') =>
    `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;

  it('keeps the look and the links of the words that stay', () => {
    const parts = word(
      `<w:p>${run('Red ', '<w:color w:val="FF0000"/>')}<w:hyperlink w:anchor="x">${run('link', '<w:u w:val="single"/>')}</w:hyperlink>${run(' end')}</w:p>`,
    );
    const [p] = readWord(parts) as [Block & { type: 'paragraph' }];
    const { parts: written } = writeWord(parts, [{ ...p, runs: [{ text: 'Red new link end!' }] }]);
    expect(body(written)).toBe(
      `<w:p>${run('Red new ', '<w:color w:val="FF0000"/>')}<w:hyperlink w:anchor="x">${run('link', '<w:u w:val="single"/>')}</w:hyperlink>${run(' end!')}</w:p>`,
    );
  });

  it('splits a paragraph, and each half keeps its look', () => {
    const parts = word(
      `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run('one ', '<w:sz w:val="40"/>')}${run('two', '<w:sz w:val="20"/>')}</w:p>`,
    );
    const [p] = readWord(parts) as [Block & { type: 'paragraph' }];
    const { parts: written } = writeWord(parts, [
      { ...p, runs: [{ text: 'one' }] },
      { ...p, runs: [{ text: 'two' }], heading: 2 },
    ]);
    expect(body(written)).toBe(
      `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run('one', '<w:sz w:val="40"/>')}</w:p>` +
        `<w:p><w:pPr><w:pStyle w:val="Heading2"/><w:jc w:val="center"/></w:pPr>${run('two', '<w:sz w:val="20"/>')}</w:p>`,
    );
  });

  it('tells what a changed paragraph loses, and only of a changed one', () => {
    const parts = word(
      `<w:p><w:commentRangeStart w:id="0"/>${run('a')}</w:p><w:p><w:ins>${run('b')}</w:ins></w:p>`,
    );
    const [a, b] = readWord(parts) as (Block & { type: 'paragraph' })[];
    expect(writeWord(parts, [a!, { ...b!, runs: [{ text: 'c' }] }]).losses).toEqual(['tracked']);
    expect(writeWord(parts, [b!]).losses).toEqual([]);
  });

  it('keeps pictures and page breaks inside changed text', () => {
    const parts = word(
      `<w:p>${run('a')}<w:r><w:br w:type="page"/></w:r><w:r><w:drawing/></w:r>${run('b')}</w:p>`,
    );
    const [p] = readWord(parts) as [Block & { type: 'paragraph' }];
    expect(p.runs.map((r) => r.object ?? r.text)).toEqual(['a', 'break', 'image', 'b']);
    const [a, page, image] = p.runs;
    const { parts: written } = writeWord(parts, [
      { ...p, runs: [image!, { ...a!, text: 'A' }, page!] },
    ]);
    expect(body(written)).toBe(
      `<w:p><w:r><w:drawing/></w:r>${run('A')}<w:r><w:br w:type="page"/></w:r></w:p>`,
    );
  });

  it('adds and removes columns of a table and keeps its width', () => {
    const parts = contract();
    const blocks = readWord(parts);
    const table = blocks[8] as Table;
    const { parts: written } = writeWord(
      parts,
      blocks.toSpliced(8, 1, {
        ...table,
        rows: table.rows.map((row) => ({
          ...row,
          cells: [row.cells[0]!, { blocks: [] }, row.cells[2]!],
        })),
      }),
    );
    expect(wordText(written)).toContain('| Tiền nhà |  | Mỗi tháng |');
    const more = writeWord(
      parts,
      blocks.toSpliced(8, 1, {
        ...table,
        rows: table.rows.map((row) => ({ ...row, cells: [...row.cells, { blocks: [] }] })),
      }),
    ).parts;
    const widths = [...body(more).matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]));
    expect(widths).toHaveLength(4);
    expect(widths.reduce((a, b) => a + b)).toBeCloseTo(9360, -1);
  });

  it('keeps the paper of a section whose last line is deleted', () => {
    const parts = word(
      `<w:p><w:pPr><w:sectPr/></w:pPr>${run('a')}</w:p><w:p>${run('b')}</w:p><w:sectPr/>`,
    );
    const { parts: written } = writeWord(parts, readWord(parts).slice(1));
    expect(body(written)).toBe(
      `<w:p><w:pPr><w:sectPr/></w:pPr></w:p><w:p>${run('b')}</w:p><w:sectPr/>`,
    );
  });

  it('writes a new file from Markdown', () => {
    const text =
      '# Đơn xin nghỉ\n\nTôi tên là **An**, *kế toán*.\n\n1. Nghỉ 2 ngày\n2. Từ thứ hai\n\n- a\n  - b\n\n| Ngày | Lý do |\n| --- | --- |\n| 1/1 | Tết |';
    const { parts } = writeWord(emptyWord(), parseMarkdown(text));
    expect(wordText(unpack(pack(parts)))).toBe(
      text.replace('2. Từ thứ hai\n\n- a', '2. Từ thứ hai\n- a'),
    );
  });

  it('starts a new numbered list at 1', () => {
    const { parts } = writeWord(emptyWord(), parseMarkdown('1. a\n2. b\n\ntext\n\n1. c'));
    expect(wordText(parts)).toBe('1. a\n2. b\n\ntext\n\n1. c');
    const lists = readWord(parts).map((b) => (b.type === 'paragraph' ? b.list : null));
    expect(listLabels(parts)(lists)).toEqual(['1.', '2.', null, '1.']);
    expect(listLabels(parts)([lists[0]!, { ...lists[0]!, id: undefined }])).toEqual(['1.', '1.']);
  });
});

describe('editWord', () => {
  it('refuses numbers that are not there and says how many there are', () => {
    const blocks = readWord(contract());
    expect(() => editWord(blocks, [{ action: 'delete', block: 99 }])).toThrow('the file has');
    expect(() => editWord(blocks, [{ action: 'replace', block: 1, text: ' ' }])).toThrow('empty');
    expect(() =>
      editWord(blocks, [
        { action: 'delete', block: 1 },
        { action: 'replace', block: 1, text: 'x' },
      ]),
    ).toThrow('twice');
  });
});

describe('numbers and pictures in what an AI changes', () => {
  const items = (label: string, inner: string) =>
    `<w:abstractNum ${W} w:abstractNumId="1">${label}</w:abstractNum>${inner}`;
  const lvl = (n: number, text: string) =>
    `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="${text}"/></w:lvl>`;
  const p = (text: string, level: number | null, more = '') =>
    `<w:p>${level === null ? '' : `<w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr></w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r>${more}</w:p>`;
  const law = (inner: string): Parts => {
    const parts = word(inner);
    const numbering = items(
      lvl(0, 'Điều %1.') + lvl(1, '%1.%2.'),
      '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>',
    );
    parts['word/numbering.xml'] = strToU8(`<w:numbering ${W}>${numbering}</w:numbering>`);
    parts['word/_rels/document.xml.rels'] = strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>',
    );
    return parts;
  };
  const change = (parts: Parts, edits: Parameters<typeof editWord>[1]) =>
    wordText(writeWord(parts, editWord(readWord(parts), edits)).parts).split(/\n+/);
  const replace = (block: number, text: string) => ({ action: 'replace' as const, block, text });

  it('keeps the numbers Word writes, whether the AI repeats them or not', () => {
    const parts = law(p('Bên', 0) + p('Giá', 0) + p('Trả', 1) + p('Hạn', 0));
    const before = ['Điều 1. Bên', 'Điều 2. Giá', '2.1. Trả', 'Điều 3. Hạn'];
    const lines = (list: string[]) => list.map((line) => line.trim());
    expect(lines(change(parts, []))).toEqual(before);
    for (const text of ['Điều 2. Giá trị', '**Điều 2. Giá trị**', 'Giá trị', 'Điều 5. Giá trị']) {
      const now = lines(change(parts, [replace(2, text)]));
      expect(now.map((line) => line.replaceAll('*', ''))).toEqual(
        before.with(1, 'Điều 2. Giá trị'),
      );
    }
    expect(lines(change(parts, [replace(3, '2.1. Trả tiền')]))).toEqual(
      before.with(2, '2.1. Trả tiền'),
    );
    expect(
      lines(change(parts, [{ action: 'insert_after', block: 3, text: 'Điều 3. Phạt' }])),
    ).toEqual([...before.slice(0, 3), 'Điều 3. Phạt', 'Điều 4. Hạn']);
  });

  it('keeps written numbers', () => {
    const text = '1. A\n\ntext\n\n2. B\n\nmore\n\n3. C';
    expect(wordText(writeWord(emptyWord(), parseMarkdown(text)).parts)).toBe(text);
    const from = '4. D\n5. E\n\ntext\n\n8. H';
    expect(wordText(writeWord(emptyWord(), parseMarkdown(from)).parts)).toBe(from);
    const lazy = writeWord(emptyWord(), parseMarkdown('1. a\n1. b')).parts;
    expect(wordText(lazy)).toBe('1. a\n2. b');
    const typed = word(p('5. Thanh toán', null));
    expect(change(typed, [replace(1, '5. Thanh toán trước')])).toEqual(['5. Thanh toán trước']);
    expect(
      body(writeWord(typed, editWord(readWord(typed), [replace(1, '6. X')])).parts),
    ).not.toContain('numPr');
  });

  it('keeps a picture where the AI writes its sign, and asks when its place is not clear', () => {
    const picture = '<w:r><w:drawing/></w:r>';
    const middle = word(
      `<w:p>${picture}</w:p>` + p('Giá', null, `${picture}<w:r><w:t> là 5</w:t></w:r>`),
    );
    expect(change(middle, [replace(2, 'Giá mới[image] là 6')])).toEqual([
      '[image]',
      'Giá mới[image] là 6',
    ]);
    expect(() => change(middle, [replace(2, 'Giá là 6')])).toThrow(
      'write [image] where it belongs',
    );
    const last = word(p('Hình 1', null, picture));
    expect(change(last, [replace(1, 'Hình 2')])).toEqual(['Hình 2[image]']);
    expect(change(last, [replace(1, '[image]Hình 2')])).toEqual(['[image]Hình 2']);
  });

  it('tells about hidden text, and writes no signs Word refuses', () => {
    const parts = word(
      `<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>x</w:t></w:r><w:r><w:t>a</w:t></w:r></w:p>`,
    );
    const written = writeWord(parts, editWord(readWord(parts), [replace(1, 'b\u000bc\u0001')]));
    expect(written.losses).toEqual(['hidden']);
    expect(body(written.parts)).toMatch(/>b<\/w:t><w:br\/>.*>c</);
  });
});
