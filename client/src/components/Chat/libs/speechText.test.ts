import { describe, expect, it } from 'vitest';
import { languageOf, piecesOf, sentencesOf } from './speechText';

const read = (markdown: string) => sentencesOf(markdown, 200);
const table = (rows: number) =>
  [
    '| Món | Giá |',
    '|---|---|',
    ...Array.from({ length: rows }, (_, i) => `| Trà ${i} | ${i} |`),
  ].join('\n');

describe('sentencesOf', () => {
  it('reads the words, not the marks', () => {
    expect(
      read('## Kết quả ✅\n\nGiá **tăng** `5%`. Xem [bảng giá](https://a.vn/x)!\n\n- một\n- hai'),
    ).toEqual(['Kết quả.', 'Giá tăng 5%.', 'Xem bảng giá!', 'một.', 'hai.']);
  });

  it('leaves out code, pictures and the numbers of sources', () => {
    expect(
      read('Đây là mã:\n\n```js\nalert(1)\n```\n\n![ảnh](x.png)\n\nTheo báo [1](https://a.vn).'),
    ).toEqual(['Đây là mã:', 'Theo báo.']);
  });

  it('says where an address leads, not the address', () => {
    expect(read('Xem https://www.vnexpress.net/tin/a-1.html?b=2 nhé')).toEqual([
      'Xem vnexpress.net nhé.',
    ]);
  });

  it('reads short tables by row and skips long ones', () => {
    expect(read(table(2))).toEqual(['Món, Giá.', 'Trà 0, 0.', 'Trà 1, 1.']);
    expect(read(`Bảng:\n\n${table(6)}`)).toEqual(['Bảng:']);
  });

  it('cuts a sentence that is too long at a space', () => {
    const pieces = sentencesOf('chữ '.repeat(60), 50);
    expect(pieces.every((p) => p.length <= 50 && !p.startsWith(' '))).toBe(true);
    expect(pieces.join(' ')).toBe(`${'chữ '.repeat(60).trim()}.`);
    expect(sentencesOf('a'.repeat(120), 50).map((p) => p.length)).toEqual([50, 50, 21]);
  });
});

describe('piecesOf', () => {
  it('puts sentences together up to the limit', () => {
    expect(piecesOf(['aaa.', 'bbb.', 'ccc.'], 9)).toEqual(['aaa. bbb.', 'ccc.']);
  });
});

describe('languageOf', () => {
  it.each([
    ['Chào bạn, đây là hàm useState trong React.', 'vi'],
    ['The word "phở" is Vietnamese, but this sentence is in plain English for all of us.', 'en'],
    ['12 + 3', 'en'],
  ])('%s', (text, language) => expect(languageOf(text)).toBe(language));
});
