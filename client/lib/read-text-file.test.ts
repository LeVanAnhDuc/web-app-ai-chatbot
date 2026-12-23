import { describe, expect, it, vi } from 'vitest';
import { readTextFile } from './read-text-file';

const bytes = (...b: number[]) => new Uint8Array(b);

describe('readTextFile', () => {
  it.each(['de-cuong.md', 'Ghi chú.TXT'])('reads %s as UTF-8', async (name) => {
    expect(await readTextFile(new File(['Đề cương\nchương 1'], name))).toEqual({
      ok: true,
      name,
      text: 'Đề cương\nchương 1',
    });
  });

  it('leaves a byte order mark out', async () => {
    const file = new File([bytes(0xef, 0xbb, 0xbf), 'chào'], 'a.txt');
    expect(await readTextFile(file)).toMatchObject({ ok: true, text: 'chào' });
  });

  it.each(['a.pdf', 'a.docx', 'txt', 'a.md.exe'])('refuses %s by its name', async (name) => {
    expect(await readTextFile(new File(['x'], name))).toEqual({ ok: false, reason: 'type' });
  });

  it.each([
    ['UTF-16 with a mark', bytes(0xff, 0xfe, 0x01, 0x1e)],
    ['UTF-16 without one', bytes(0x61, 0x00, 0x10, 0x01)],
    ['Windows-1258', bytes(0x63, 0x68, 0xe0, 0x6f)],
  ])('refuses %s instead of showing garbled text', async (_, content) => {
    expect(await readTextFile(new File([content], 'a.txt'))).toEqual({
      ok: false,
      reason: 'encoding',
    });
  });

  it('refuses a file above 200 KB without reading it', async () => {
    const file = new File(['x'.repeat(200 * 1024 + 1)], 'a.txt');
    const read = vi.spyOn(file, 'arrayBuffer');
    expect(await readTextFile(file)).toEqual({ ok: false, reason: 'too-large' });
    expect(read).not.toHaveBeenCalled();
  });
});
