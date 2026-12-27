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

/** The `<title>` of a page; '' without one. */
export function pageTitle(code: string): string {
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
    if (kind) pages.push({ kind, title: pageTitle(code), code, closed, start: open!.start, end });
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

/** Characters of a page the user saved. */
export const PAGE_CODE_MAX = 200_000;
/** Pages the user saved in one conversation. */
export const PAGE_EDITS_MAX = 100;

/** Body of `POST /conversations/:id/page-edits`. */
export interface NewPageEdit {
  /** The answer whose page was changed. */
  messageId: string;
  /** The last message there was: what is written later is newer than this version. */
  after: string;
  /** The page it is a version of (`PageGroup.key`). */
  key: string;
  code: string;
}

/** A version of a page that the user wrote. */
export interface PageEdit extends NewPageEdit {
  id: string;
}

export interface PageVersion {
  code: string;
  /** False while it is being written, and when the answer was cut off in it. */
  closed: boolean;
  /** The answer it is in, or the one the user started from. */
  messageId: string;
  /** Set for a version the user wrote. */
  editId?: string;
}

/** All versions of one page in a conversation, oldest first. */
export interface PageGroup {
  key: string;
  kind: PageBlock['kind'];
  /** Of the newest version. */
  title: string;
  versions: PageVersion[];
}

/**
 * The pages of the answers `messages` (oldest first) and what the user made of them. Writing the
 * newest version again word for word adds no version. A page whose title the user changed stays the
 * same page, also when an answer goes on under the new title.
 */
export function groupPages(
  messages: { id: string; texts: string[] }[],
  edits: PageEdit[] = [],
): PageGroup[] {
  const groups = new Map<string, PageGroup>();
  const renamed = new Map<string, string>();
  const place = new Map(messages.map(({ id }, i) => [id, i]));
  const editsAt = new Map<number, PageEdit[]>();
  for (const edit of edits) {
    // The message it came after may be gone, as when it was asked again: that one is newer.
    const at = place.get(edit.after) ?? place.get(edit.messageId);
    if (at === undefined || !place.has(edit.messageId)) continue;
    editsAt.set(at, [...(editsAt.get(at) ?? []), edit]);
  }
  messages.forEach(({ id, texts }, i) => {
    for (const { kind, title, code, closed } of texts.flatMap(findPages)) {
      const own = pageKey({ kind, title });
      const key = renamed.get(own) ?? own;
      const group = groups.get(key);
      const version = { code, closed, messageId: id };
      if (!group) groups.set(key, { key, kind, title, versions: [version] });
      // The newest once more is no version; an older one is: the user went back to it.
      else if (group.versions.at(-1)!.code !== code) {
        group.title = title;
        group.versions.push(version);
      }
    }
    for (const { id: editId, key, code, messageId } of editsAt.get(i) ?? []) {
      // The key comes from a browser that may have had only the end of a long chat, where a
      // page renamed before goes by its later name. The answer it was made from is certain.
      const known = [groups.get(key), groups.get(renamed.get(key) ?? key)];
      const holds = (g?: PageGroup) => g?.versions.some((v) => v.messageId === messageId);
      const holders = [...groups.values()].filter(holds);
      const group =
        known.find(holds) ??
        (holders.length === 1 ? holders[0] : undefined) ??
        known[0] ??
        known[1];
      if (!group) continue;
      group.title = pageTitle(code);
      group.versions.push({ code, closed: true, messageId, editId });
      const own = pageKey(group);
      if (own !== group.key && !groups.has(own)) renamed.set(own, group.key);
    }
  });
  return [...groups.values()];
}

/** `code` as a block of markdown, whatever backticks it has itself. */
export function fenced(kind: PageBlock['kind'], code: string): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${kind}\n${code}\n${fence}`;
}
