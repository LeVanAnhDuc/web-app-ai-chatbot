interface AudioType {
  mediaType: string;
  /** The provider goes by the name of the file. */
  extension: string;
}

const at = (bytes: Buffer, from: number, text: string) =>
  bytes.toString('latin1', from, from + text.length) === text;

/** By its first bytes: what a browser records, whatever it says it is. */
export function audioType(bytes: Buffer): AudioType | null {
  if (bytes.length >= 4 && bytes.readUInt32BE(0) === 0x1a45dfa3) {
    return { mediaType: 'audio/webm', extension: 'webm' };
  }
  if (at(bytes, 4, 'ftyp')) return { mediaType: 'audio/mp4', extension: 'm4a' };
  if (at(bytes, 0, 'OggS')) return { mediaType: 'audio/ogg', extension: 'ogg' };
  if (at(bytes, 0, 'RIFF') && at(bytes, 8, 'WAVE')) {
    return { mediaType: 'audio/wav', extension: 'wav' };
  }
  return null;
}
