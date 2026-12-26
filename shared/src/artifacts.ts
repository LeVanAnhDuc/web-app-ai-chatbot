/** A whole page or drawing that an answer contains as a fenced code block (FR-33). */
export interface PageBlock {
  kind: 'html' | 'svg';
  /** Its `<title>`; '' without one. */
  title: string;
  code: string;
  /** False while it is being written, and when the answer was cut off in it. */
  closed: boolean;
  /** Where the fence is in the text, its two fence lines included: `[start, end)`. */
  start: number;
  end: number;
}

const OPENING = /^( {0,3})(`{3,}|~{3,})[ \t]*([\w+-]*)[^`\n]*$/;
const BEFORE_PAGE = String.raw`^(?:\s|<!--[\s\S]*?-->|<\?xml[^>]*>)*`;
const HTML_PAGE = new RegExp(`${BEFORE_PAGE}<(?:!doctype\\s+html|html)[\\s>]`, 'i');
const SVG_IMAGE = new RegExp(`${BEFORE_PAGE}(?:<!doctype\\s+svg[^>]*>\\s*)?<svg[\\s>]`, 'i');
const TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i;
const TITLE_SHOWN_MAX = 100;

const ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
  '&amp;': '&',
};

function titleOf(code: string): string {
  const raw = TITLE.exec(code)?.[1] ?? '';
  const text = raw
    .replace(/&(?:lt|gt|quot|#39|nbsp|amp);/g, (entity) => ENTITIES[entity]!)
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(text).slice(0, TITLE_SHOWN_MAX).join('');
}

/** What a code block is; undefined for a piece of a page and for any other code. */
export function pageKind(language: string | null, code: string): PageBlock['kind'] | undefined {
  const name = language?.toLowerCase() ?? '';
  if ((name === 'html' || name === '') && HTML_PAGE.test(code)) return 'html';
  if (['svg', 'xml', 'html', ''].includes(name) && SVG_IMAGE.test(code)) return 'svg';
  return undefined;
}

/** The pages in the markdown of an answer, in order. */
export function findPages(text: string): PageBlock[] {
  const pages: PageBlock[] = [];
  if (!text.includes('```') && !text.includes('~~~')) return pages;
  let open: { indent: number; fence: string; language: string; start: number } | undefined;
  let lines: string[] = [];
  const add = (end: number, closed: boolean) => {
    const code = lines.join('\n');
    const kind = pageKind(open!.language, code);
    if (kind) pages.push({ kind, title: titleOf(code), code, closed, start: open!.start, end });
  };

  let at = 0;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    const next = at + raw.length + 1;
    if (!open) {
      const [, indent, fence, language] = OPENING.exec(line) ?? [];
      if (fence) open = { indent: indent!.length, fence, language: language!, start: at };
      lines = [];
    } else {
      const mark = line.trim();
      const closes =
        mark.length >= open.fence.length &&
        mark === open.fence[0]!.repeat(mark.length) &&
        /^ {0,3}\S/.test(line);
      if (closes) {
        add(Math.min(next - 1, text.length), true);
        open = undefined;
      } else {
        lines.push(line.replace(new RegExp(`^ {0,${open.indent}}`), ''));
      }
    }
    at = next;
  }
  if (open) add(text.length, false);
  return pages;
}

/** Pages with the same key are versions of one page. */
export function pageKey({ kind, title }: Pick<PageBlock, 'kind' | 'title'>): string {
  return `${kind}:${title.normalize('NFC').toLowerCase()}`;
}
