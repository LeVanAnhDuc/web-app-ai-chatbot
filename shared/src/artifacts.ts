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
const HTML_PAGE = /^<(?:!doctype\s+html|html)[\s>]/i;
const SVG_IMAGE = /^<svg[\s>]/i;
const SVG_DOCTYPE = /^<!doctype\s+svg[\s>]/i;
const TITLE_SHOWN_MAX = 100;

const ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
  '&amp;': '&',
};

/**
 * The code from its first element on, without the space, comments and XML declaration before it.
 * Step by step and not with one expression: a model can write thousands of comments, and
 * backtracking over them would stop the server.
 */
function fromFirstElement(code: string): string {
  let at = 0;
  const skipPast = (end: string) => {
    const found = code.indexOf(end, at);
    at = found === -1 ? code.length : found + end.length;
  };
  for (;;) {
    while (at < code.length && code[at]!.trim() === '') at++;
    if (code.startsWith('<!--', at)) skipPast('-->');
    else if (code.startsWith('<?xml', at)) skipPast('>');
    else if (SVG_DOCTYPE.test(code.slice(at, at + 40))) skipPast('>');
    else return code.slice(at, at + 40);
  }
}

function titleOf(code: string): string {
  const lower = code.toLowerCase();
  const tag = lower.indexOf('<title');
  const start = tag === -1 ? -1 : lower.indexOf('>', tag) + 1;
  const end = start > 0 ? lower.indexOf('</title', start) : -1;
  const raw = end === -1 ? '' : code.slice(start, end);
  const text = raw
    .replace(/&(?:lt|gt|quot|#39|nbsp|amp);/g, (entity) => ENTITIES[entity]!)
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(text).slice(0, TITLE_SHOWN_MAX).join('');
}

/** What a code block is; undefined for a piece of a page and for any other code. */
export function pageKind(language: string | null, code: string): PageBlock['kind'] | undefined {
  const name = language?.toLowerCase() ?? '';
  if (!['html', 'svg', 'xml', ''].includes(name)) return undefined;
  const first = fromFirstElement(code);
  if ((name === 'html' || name === '') && HTML_PAGE.test(first)) return 'html';
  if (SVG_IMAGE.test(first)) return 'svg';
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
