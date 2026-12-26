/** Files a message may carry. */
export const ATTACHMENTS_MAX = 4;
export const ATTACHMENT_BYTES_MAX = 10 * 1024 * 1024;
/** Characters of a file the AI is given at most; the rest is cut when it is uploaded. */
export const ATTACHMENT_TEXT_MAX = 40_000;
/** What one account may store. */
export const ATTACHMENTS_BYTES_PER_USER = 200 * 1024 * 1024;

/** An uploaded file (`POST /attachments`), as a message shows it. */
export interface AttachmentInfo {
  id: string;
  name: string;
  /** `file`: only its text was kept, `image`: `GET /attachments/:id/content` has it. */
  kind: 'image' | 'file';
  size: number;
  /** The text was longer than the AI is given. */
  cut?: true;
}
