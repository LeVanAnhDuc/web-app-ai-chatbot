/** Far above the 20 000 characters a project may hold; keeps a wrong pick from being read. */
const FILE_MAX_BYTES = 200 * 1024;

export type TextFile =
  | { ok: true; name: string; text: string }
  | { ok: false; reason: 'type' | 'encoding' | 'too-large' };

/** Reads a `.txt` or `.md` file here in the browser; anything that is not UTF-8 is refused. */
export async function readTextFile(file: File): Promise<TextFile> {
  if (!/\.(txt|md)$/i.test(file.name)) return { ok: false, reason: 'type' };
  if (file.size > FILE_MAX_BYTES) return { ok: false, reason: 'too-large' };
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    // UTF-16 without a mark can pass as UTF-8, full of NULs that no text file has.
    if (text.includes('\0')) return { ok: false, reason: 'encoding' };
    return { ok: true, name: file.name, text };
  } catch {
    return { ok: false, reason: 'encoding' };
  }
}
