import { officeFormat } from '@ai-chatbot/shared/office';
import { ATTACHMENT_TEXT_MAX } from '@ai-chatbot/shared';
import type { FieldErrorCode, FileFormat } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { cut, storable } from '../../common/text/storable.js';
import { extractText } from './file-jobs.js';

export type ReadUpload =
  | { kind: 'image'; mediaType: string }
  | {
      kind: 'file';
      text: string;
      cut: boolean;
      /** Set when the file is more than its text, so that its bytes are kept. */
      mediaType?: string;
    };

/** What is stored of the text of a file. */
export const textColumns = (text: string, isCut = false) => ({
  text: cut(text, ATTACHMENT_TEXT_MAX),
  cut: isCut || text.length > ATTACHMENT_TEXT_MAX,
});

/** Of the files whose original is kept. */
export const MEDIA_TYPES: Record<FileFormat, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export const refused = (code: FieldErrorCode) =>
  new ApiException(400, { code: 'VALIDATION_FAILED', fields: { file: code } });

const startsWith = (bytes: Buffer, at: number, text: string) =>
  bytes.toString('latin1', at, at + text.length) === text;

/** The app draws every image anew, at most 1568 px wide and high. */
const SIDE_MAX = 4096;
const sideOk = (side: number) => side > 0 && side <= SIDE_MAX;

/** Width and height lie in the first frame header (SOF) of a JPEG. */
function jpegSizeOk(bytes: Buffer): boolean {
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      return (
        sideOk(bytes.readUInt16BE(at + 5)) && sideOk(bytes.readUInt16BE(at + 7))
      );
    }
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return false;
}

/**
 * PNG and JPEG are what the app makes of any image. By the bytes, as a name or a header
 * says what the sender likes, and whole: a broken image would fail every later question.
 */
export function imageType(bytes: Buffer): string | null {
  if (startsWith(bytes, 0, '\x89PNG\r\n\x1a\n')) {
    const whole =
      bytes.length > 45 &&
      startsWith(bytes, 12, 'IHDR') &&
      sideOk(bytes.readUInt32BE(16)) &&
      sideOk(bytes.readUInt32BE(20)) &&
      startsWith(bytes, bytes.length - 8, 'IEND');
    return whole ? 'image/png' : null;
  }
  const isJpeg =
    startsWith(bytes, 0, '\xff\xd8\xff') &&
    startsWith(bytes, bytes.length - 2, '\xff\xd9');
  return isJpeg && jpegSizeOk(bytes) ? 'image/jpeg' : null;
}

/** Null for what is no text: bytes that are not Unicode, or control characters. */
function decode(bytes: Buffer): string | null {
  const utf16 =
    startsWith(bytes, 0, '\xff\xfe') || startsWith(bytes, 0, '\xfe\xff');
  const encoding = !utf16
    ? 'utf-8'
    : bytes[0] === 0xff
      ? 'utf-16le'
      : 'utf-16be';
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    // eslint-disable-next-line no-control-regex
    return /[\x00-\x08\x0e-\x1a\x1c-\x1f]/.test(text) ? null : text;
  } catch {
    return null;
  }
}

/** What an uploaded file is, and its text; throws the reason why it is not taken. */
export async function readUpload(
  bytes: Buffer,
  signal?: AbortSignal,
): Promise<ReadUpload> {
  if (bytes.length === 0) throw refused('FILE_EMPTY');
  const mediaType = imageType(bytes);
  if (mediaType) return { kind: 'image', mediaType };

  let text: string;
  let isCut = false;
  let kept: string | undefined;
  // The mark may come a little later in a PDF, but also in a text about PDFs.
  const marked = bytes.subarray(0, 1024).indexOf('%PDF-');
  const office = officeFormat(bytes);
  const decoded = marked === 0 || office ? null : decode(bytes);
  if (office) {
    const read = await extractText(office, bytes, ATTACHMENT_TEXT_MAX, {
      signal,
    });
    if (!read) throw refused('OFFICE_UNREADABLE');
    text = storable(read.text).trim();
    kept = MEDIA_TYPES[office];
  } else if (decoded !== null) {
    text = storable(decoded).replaceAll('\r\n', '\n').trim();
    if (!text) throw refused('FILE_EMPTY');
  } else if (marked >= 0) {
    const read = await extractText('pdf', bytes, ATTACHMENT_TEXT_MAX, {
      signal,
    });
    if (!read) throw refused('PDF_UNREADABLE');
    text = storable(read.text).trim();
    if (!text) throw refused('PDF_NO_TEXT');
    isCut = read.cut;
    kept = MEDIA_TYPES.pdf;
  } else {
    // What Word and Excel wrote until 2007, and what they write with a password.
    throw refused(
      startsWith(bytes, 0, '\xd0\xcf\x11\xe0')
        ? 'OFFICE_OLD'
        : 'FILE_UNSUPPORTED',
    );
  }
  return {
    kind: 'file',
    ...textColumns(text, isCut),
    ...(kept && { mediaType: kept }),
  };
}
