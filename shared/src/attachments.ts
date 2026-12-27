/** Files a message may carry. */
export const ATTACHMENTS_MAX = 4;
export const ATTACHMENT_BYTES_MAX = 10 * 1024 * 1024;
/** Characters of a file the AI is given at most; the rest is cut when it is uploaded. */
export const ATTACHMENT_TEXT_MAX = 40_000;
/** What one account may store. */
export const ATTACHMENTS_BYTES_PER_USER = 200 * 1024 * 1024;

/** Files whose original is kept, to show it. */
export type FileFormat = 'pdf' | 'docx' | 'xlsx';

/** An uploaded file (`POST /attachments`), as a message shows it. */
export interface AttachmentInfo {
  id: string;
  name: string;
  /** `file`: the AI is given its text (`GET /attachments/:id/text`). */
  kind: 'image' | 'file';
  /** What the original is, when it was kept beside the text (`GET /attachments/:id/content`). */
  format?: FileFormat;
  size: number;
  /** The text was longer than the AI is given. */
  cut?: true;
}

/** A sent file, as the list of the account shows it (`GET /files`). */
export interface StoredFile extends AttachmentInfo {
  createdAt: string;
  conversation: { id: string; title: string };
  /** The message it is in. */
  messageId: string;
}

export interface StoredFilePage {
  items: StoredFile[];
  nextCursor: string | null;
  /** Bytes the account uses, of `ATTACHMENTS_BYTES_PER_USER`. */
  used: number;
}
