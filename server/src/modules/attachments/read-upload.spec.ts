import { describe, expect, it } from 'vitest';
import { ATTACHMENT_TEXT_MAX } from '@ai-chatbot/shared';
import { makePdf } from '../../../test/utils/pdf.js';
import { pdfText } from './pdf-text.js';
import { readUpload } from './read-upload.js';

const code = async (bytes: Buffer) =>
  readUpload(bytes).then(
    () => null,
    (err: { getResponse(): { fields: { file: string } } }) =>
      err.getResponse().fields.file,
  );

describe('readUpload', () => {
  it.each([
    ['image/png', Buffer.from('\x89PNG\r\n\x1a\nrest', 'latin1')],
    ['image/jpeg', Buffer.from('\xff\xd8\xff\xe0rest', 'latin1')],
    ['image/gif', Buffer.from('GIF89arest')],
    ['image/webp', Buffer.from('RIFF\x00\x00\x00\x00WEBPrest', 'latin1')],
  ])('knows %s by its first bytes', async (mediaType, bytes) => {
    expect(await readUpload(bytes)).toEqual({ kind: 'image', mediaType });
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

  it('reads every page of a PDF', async () => {
    expect(await readUpload(makePdf(['Page one', '', 'Page three']))).toEqual({
      kind: 'file',
      text: 'Page one\n\nPage three',
      cut: false,
    });
  });

  it.each([
    ['FILE_EMPTY', Buffer.alloc(0)],
    ['FILE_EMPTY', Buffer.from(' \n ')],
    ['FILE_UNSUPPORTED', Buffer.from('PK\x03\x04\x00\x00', 'latin1')],
    ['FILE_UNSUPPORTED', Buffer.from([0xc3, 0x28, 0x61])],
    ['PDF_UNREADABLE', Buffer.from('%PDF-1.4 and nothing else')],
    ['PDF_NO_TEXT', makePdf([''])],
  ])('refuses with %s', async (expected, bytes) => {
    expect(await code(bytes)).toBe(expected);
  });
});

describe('pdfText', () => {
  it('reads no more pages than allowed', async () => {
    const pdf = makePdf(['one', 'two', 'three']);
    expect(await pdfText(pdf, 1000, { ms: 15_000, pages: 2 })).toEqual({
      text: 'one\n\ntwo',
      cut: true,
    });
  });

  it('gives up after its time, and the next ones still get their turn', async () => {
    const pdf = makePdf(['one']);
    const slow = [1, 2, 3].map(() => pdfText(pdf, 1000, { ms: 1, pages: 9 }));
    expect(await Promise.all(slow)).toEqual([null, null, null]);
    expect(await pdfText(pdf, 1000)).toEqual({ text: 'one', cut: false });
  });
});
