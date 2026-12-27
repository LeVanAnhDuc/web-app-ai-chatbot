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
  /** The message it is in; null for one the AI made. */
  messageId: string | null;
}

export interface StoredFilePage {
  items: StoredFile[];
  nextCursor: string | null;
  /** Bytes the account uses, of `ATTACHMENTS_BYTES_PER_USER`. */
  used: number;
}

/**
 * One version of a Word or Excel file; `id` is that of its content
 * (`GET /attachments/:id/content`). The first has the id of the file.
 */
export interface FileVersion {
  id: string;
  version: number;
  author: 'user' | 'ai';
  size: number;
  /** The AI reads only its beginning. */
  cut?: true;
  createdAt: string;
}

/** A file with its versions, oldest first (`GET /attachments/:id/versions`). */
export interface FileVersions {
  name: string;
  format: FileFormat;
  items: FileVersion[];
}

/** `ToolStepInfo.pluginId` of the built-in tools for Word and Excel files. */
export const OFFICE_TOOLS_ID = 'office';

/** What may be left behind when a Word or Excel file is changed. */
export type OfficeLoss = 'tracked' | 'comment' | 'field' | 'control' | 'hidden' | 'pivot';

/** What a tool that made or changed a Word or Excel file gives back. */
export interface DocumentResult {
  /** Of the file, whatever its version. */
  fileId: string;
  name: string;
  format: 'docx' | 'xlsx';
  version: number;
  losses?: OfficeLoss[];
}

/** The file in the result of a tool, or null. */
export function documentOf(output: unknown): DocumentResult | null {
  const file = output as Partial<DocumentResult> | null;
  return typeof file === 'object' &&
    typeof file?.fileId === 'string' &&
    typeof file.name === 'string' &&
    typeof file.version === 'number' &&
    (file.format === 'docx' || file.format === 'xlsx')
    ? (file as DocumentResult)
    : null;
}
