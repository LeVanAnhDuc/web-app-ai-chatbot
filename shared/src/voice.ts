/** Which halves of voice the server has a key for (FR-52, FR-53). */
export interface VoiceInfo {
  listen: boolean;
  speak: boolean;
}

export const VOICE_LANGUAGES = ['vi', 'en'] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];

/** A recording ends by itself after this long. */
export const VOICE_SECONDS_MAX = 180;
/** Three minutes in any format a browser records, with room to spare. */
export const VOICE_BYTES_MAX = 8 * 1024 * 1024;

/** Characters read out in one request: about half a minute, so the first one is soon there. */
export const SPEECH_CHARS_MAX = 500;
