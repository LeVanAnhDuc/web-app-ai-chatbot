import { ATTACHMENT_TEXT_MAX } from '@ai-chatbot/shared';
import type { FieldErrorCode } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { cut, storable } from '../../common/text/storable.js';
import { pdfText } from './pdf-text.js';

export type ReadUpload =
  | { kind: 'image'; mediaType: string }
  | { kind: 'file'; text: string; cut: boolean };

export const refused = (code: FieldErrorCode) =>
  new ApiException(400, { code: 'VALIDATION_FAILED', fields: { file: code } });

const startsWith = (bytes: Buffer, at: number, text: string) =>
  bytes.toString('latin1', at, at + text.length) === text;

/** By its first bytes: a name or a header says what the sender likes. */
export function imageType(bytes: Buffer): string | null {
  if (startsWith(bytes, 0, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (startsWith(bytes, 0, '\xff\xd8\xff')) return 'image/jpeg';
  if (startsWith(bytes, 0, 'GIF87a') || startsWith(bytes, 0, 'GIF89a')) {
    return 'image/gif';
  }
  return startsWith(bytes, 0, 'RIFF') && startsWith(bytes, 8, 'WEBP')
    ? 'image/webp'
    : null;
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
export async function readUpload(bytes: Buffer): Promise<ReadUpload> {
  if (bytes.length === 0) throw refused('FILE_EMPTY');
  const mediaType = imageType(bytes);
  if (mediaType) return { kind: 'image', mediaType };

  let text: string;
  let isCut = false;
  if (bytes.subarray(0, 1024).includes('%PDF-')) {
    const read = await pdfText(bytes, ATTACHMENT_TEXT_MAX);
    if (!read) throw refused('PDF_UNREADABLE');
    text = storable(read.text).trim();
    if (!text) throw refused('PDF_NO_TEXT');
    isCut = read.cut;
  } else {
    const decoded = decode(bytes);
    if (decoded === null) throw refused('FILE_UNSUPPORTED');
    text = storable(decoded).replaceAll('\r\n', '\n').trim();
    if (!text) throw refused('FILE_EMPTY');
  }
  return {
    kind: 'file',
    text: cut(text, ATTACHMENT_TEXT_MAX),
    cut: isCut || text.length > ATTACHMENT_TEXT_MAX,
  };
}
