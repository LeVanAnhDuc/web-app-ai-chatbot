import { deflateSync } from 'node:zlib';

/** A small PDF with one line of text on each page; a page without one stays empty. */
export const makePdf = (pages: string[]): Buffer =>
  build(
    pages.map((line) => ({
      dict: '',
      data: line ? `BT /F1 12 Tf 20 100 Td (${line}) Tj ET` : '',
    })),
  );

/** One page whose content is spaces, `size` bytes once it is unpacked. */
export const bombPdf = (size: number): Buffer =>
  build([
    {
      dict: '/Filter /FlateDecode ',
      data: deflateSync(Buffer.alloc(size, ' '), { level: 9 }).toString(
        'latin1',
      ),
    },
  ]);

function build(pages: { dict: string; data: string }[]): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap(({ dict, data }, i) => {
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
        `<< ${dict}/Length ${data.length} >>\nstream\n${data}\nendstream`,
      ];
    }),
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets
    .map((at) => `${String(at).padStart(10, '0')} 00000 n \n`)
    .join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
