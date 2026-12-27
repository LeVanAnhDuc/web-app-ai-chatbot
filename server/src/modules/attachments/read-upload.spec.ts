import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ATTACHMENT_TEXT_MAX } from '@ai-chatbot/shared';
import { JPEG, PNG } from '../../../test/utils/images.js';
import { bombPdf, makePdf } from '../../../test/utils/pdf.js';
import { extractText } from './extract-text.js';
import { MEDIA_TYPES, readUpload } from './read-upload.js';

function hugePng(): Buffer {
  const bytes = Buffer.from(PNG);
  bytes.writeUInt32BE(60_000, 16);
  return bytes;
}

const code = async (bytes: Buffer) =>
  readUpload(bytes).then(
    () => null,
    (err: { getResponse(): { fields: { file: string } } }) =>
      err.getResponse().fields.file,
  );

describe('readUpload', () => {
  it('knows PNG and JPEG by their bytes', async () => {
    for (const [mediaType, bytes] of [
      ['image/png', PNG],
      ['image/jpeg', JPEG],
    ] as const) {
      expect(await readUpload(bytes)).toEqual({ kind: 'image', mediaType });
    }
  });

  it.each([
    ['a cut PNG', PNG.subarray(0, -4)],
    ['a cut JPEG', JPEG.subarray(0, -4)],
    ['a PNG that is only its mark', PNG.subarray(0, 8)],
    ['a huge PNG', hugePng()],
  ])('refuses %s', async (_, bytes) => {
    expect(await code(bytes)).toBe('FILE_UNSUPPORTED');
  });

  it('reads a text about PDFs as text', async () => {
    const text = 'A file starts with %PDF-1.7';
    expect(await readUpload(Buffer.from(text))).toMatchObject({ text });
  });

  it('reads text in UTF-8 and UTF-16', async () => {
    const read = { kind: 'file', text: 'Xin chào\nbạn', cut: false };
    expect(await readUpload(Buffer.from('Xin chào\r\nbạn\n'))).toEqual(read);
    expect(
      await readUpload(Buffer.from('\ufeffXin chào\nbạn', 'utf16le')),
    ).toEqual(read);
  });

  it('cuts a long text and says so', async () => {
    const read = await readUpload(
      Buffer.from('a'.repeat(ATTACHMENT_TEXT_MAX + 1)),
    );
    expect(read).toMatchObject({ kind: 'file', cut: true });
    expect('text' in read && read.text).toHaveLength(ATTACHMENT_TEXT_MAX);
  });

  it.each([
    ['docx', 'contract.docx', '# Hợp đồng thuê nhà'],
    ['xlsx', 'sales.xlsx', '937,537.50 {=SUM(E3:E12)}'],
  ])('reads a %s file and keeps it', async (format, name, piece) => {
    const bytes = readFileSync(
      new URL(
        `../../../../shared/src/office/fixtures/${name}`,
        import.meta.url,
      ),
    );
    const read = await readUpload(bytes);
    expect(read).toMatchObject({
      kind: 'file',
      mediaType: MEDIA_TYPES[format as 'docx'],
    });
    expect(read).toHaveProperty('text', expect.stringContaining(piece));
    // Its list of parts is whole, a part is not.
    bytes.fill(0xff, 1_000, 1_400);
    expect(await code(bytes)).toBe('OFFICE_UNREADABLE');
  });

  it('reads every page of a PDF', async () => {
    expect(await readUpload(makePdf(['Page one', '', 'Page three']))).toEqual({
      kind: 'file',
      text: 'Page one\n\nPage three',
      cut: false,
      mediaType: 'application/pdf',
    });
  });

  it.each([
    ['FILE_EMPTY', Buffer.alloc(0)],
    ['FILE_EMPTY', Buffer.from(' \n ')],
    ['OFFICE_OLD', Buffer.from('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1', 'latin1')],
    ['FILE_UNSUPPORTED', Buffer.from('PK\x03\x04\x00\x00', 'latin1')],
    ['FILE_UNSUPPORTED', Buffer.from([0xc3, 0x28, 0x61])],
    ['PDF_UNREADABLE', Buffer.from('%PDF-1.4 and nothing else')],
    ['PDF_NO_TEXT', makePdf([''])],
  ])('refuses with %s', async (expected, bytes) => {
    expect(await code(bytes)).toBe(expected);
  });
});

const pdfText = (
  bytes: Uint8Array,
  max: number,
  options?: Parameters<typeof extractText>[3],
) => extractText('pdf', bytes, max, options);

describe('extractText', () => {
  it('reads no more pages than allowed', async () => {
    const pdf = makePdf(['one', 'two', 'three']);
    expect(await pdfText(pdf, 1000, { pages: 2 })).toEqual({
      text: 'one\n\ntwo',
      cut: true,
    });
  });

  it('ends a file that unpacks to more than the memory it may take', async () => {
    const bomb = bombPdf(600 * 1024 * 1024);
    expect(bomb.length).toBeLessThan(1024 * 1024);
    const before = process.memoryUsage.rss();
    expect(await pdfText(bomb, 1000)).toBeNull();
    expect(process.memoryUsage.rss() - before).toBeLessThan(100 * 1024 * 1024);
    expect(await pdfText(makePdf(['one']), 1000)).not.toBeNull();
  });

  it('gives up after its time, and the next ones still get their turn', async () => {
    const pdf = makePdf(['one']);
    const slow = [1, 2, 3].map(() => pdfText(pdf, 1000, { ms: 1 }));
    expect(await Promise.all(slow)).toEqual([null, null, null]);
    expect(await pdfText(pdf, 1000)).toEqual({ text: 'one', cut: false });
  });

  it('refuses more than may wait, and forgets those nobody waits for', async () => {
    const pdf = makePdf(['one']);
    const gone = new AbortController();
    const reads = Array.from({ length: 14 }, () =>
      pdfText(pdf, 1000, { signal: gone.signal }),
    );
    await expect(pdfText(pdf, 1000)).rejects.toMatchObject({ status: 429 });
    gone.abort();
    expect(new Set(await Promise.all(reads))).toEqual(new Set([null]));
    expect(await pdfText(pdf, 1000)).toEqual({ text: 'one', cut: false });
  });
});
