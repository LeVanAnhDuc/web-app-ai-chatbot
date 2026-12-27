import type { OfficeLoss } from '@ai-chatbot/shared';

/** What the window of a file asks of the editor in it. */
export interface EditorHandle {
  /**
   * The file as it is now, and what the changes could not keep. Null when what is being
   * typed cannot be part of it, which the user was told.
   */
  save(): { bytes: Uint8Array; losses: OfficeLoss[] } | null;
}
