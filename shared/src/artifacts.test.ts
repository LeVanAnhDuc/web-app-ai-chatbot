import { describe, expect, it } from 'vitest';
import { fenced, findPages, groupPages, pageKey, type PageEdit } from './artifacts';

const page = (title: string, body = '') =>
  `<!doctype html>\n<html><head><title>${title}</title></head><body>${body}</body></html>`;
const fence = (code: string, language = 'html') => `\`\`\`${language}\n${code}\n\`\`\``;

describe('findPages', () => {
  it('finds a whole page with its title and place', () => {
    const text = `Đây:\n\n${fence(page('Quán cà phê'))}\n\nXong.`;
    const [found, ...rest] = findPages(text);
    expect(rest).toEqual([]);
    expect(found).toMatchObject({ kind: 'html', title: 'Quán cà phê', closed: true });
    expect(found!.code).toBe(page('Quán cà phê'));
    expect(text.slice(found!.start, found!.end)).toBe(fence(page('Quán cà phê')));
  });

  it.each([
    ['a piece of HTML', fence('<div>hi</div>')],
    ['other code', fence('const a = "<!doctype html>";', 'ts')],
    ['a page shown as text', fence(page('x'), 'text')],
    ['a page without a fence', page('x')],
    ['inline code', '`<!doctype html>`'],
  ])('leaves %s alone', (_, text) => {
    expect(findPages(text)).toEqual([]);
  });

  it('accepts <html> without a doctype, a comment first, upper case and no language', () => {
    expect(findPages(fence('<html><body></body></html>'))).toHaveLength(1);
    expect(findPages(fence(`<!-- by AI -->\n${page('x')}`, 'HTML'))).toHaveLength(1);
    expect(findPages(fence(page('x'), ''))).toHaveLength(1);
  });

  it('finds SVG drawings, also in an xml fence', () => {
    const svg = '<svg viewBox="0 0 1 1"><title>Logo</title></svg>';
    expect(findPages(fence(svg, 'svg'))[0]).toMatchObject({ kind: 'svg', title: 'Logo' });
    expect(findPages(fence(`<?xml version="1.0"?>\n${svg}`, 'xml'))[0]!.kind).toBe('svg');
  });

  it('gives a page that is still being written as open', () => {
    const text = '```html\n<!doctype html>\n<html><head><title>Đang';
    expect(findPages(text)[0]).toMatchObject({ closed: false, title: '', end: text.length });
  });

  it('keeps shorter fences inside a longer one', () => {
    const text = `~~~~html\n${page('x', '\n```\ncode\n```\n')}\n~~~~`;
    const found = findPages(text);
    expect(found).toHaveLength(1);
    expect(found[0]!.code).toContain('```\ncode\n```');
  });

  it('reads Windows line ends and several pages', () => {
    const text = `${fence(page('A'))}\nvà\n${fence(page('B'))}`.replaceAll('\n', '\r\n');
    const found = findPages(text);
    expect(found.map((p) => p.title)).toEqual(['A', 'B']);
    expect(found[0]!.code).not.toContain('\r');
  });

  it('is not slowed down by thousands of comments or titles', () => {
    const started = performance.now();
    expect(findPages(fence(`${'<!---->'.repeat(20_000)}x`))).toEqual([]);
    expect(findPages(fence(`<html>${'<title>'.repeat(20_000)}`))[0]!.title).toBe('');
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('decodes and tidies a title', () => {
    expect(findPages(fence(page('  Trà &amp;\n Bánh ')))[0]!.title).toBe('Trà & Bánh');
    expect(findPages(fence(page('&amp;lt;')))[0]!.title).toBe('&lt;');
  });
});

describe('pageKey', () => {
  it('is the same for versions of one page only', () => {
    expect(pageKey({ kind: 'html', title: 'Quán' })).toBe(pageKey({ kind: 'html', title: 'QUÁN' }));
    expect(pageKey({ kind: 'html', title: 'a' })).not.toBe(pageKey({ kind: 'svg', title: 'a' }));
  });
});

describe('groupPages', () => {
  const answer = (id: string, ...codes: string[]) => ({
    id,
    texts: codes.map((code) => fence(code)),
  });
  const edit = (id: string, over: Partial<PageEdit>): PageEdit => ({
    id,
    messageId: 'a1',
    after: 'a1',
    key: 'html:a',
    code: page('A', id),
    ...over,
  });
  const order = (messages: { id: string; texts: string[] }[], edits: PageEdit[]) =>
    groupPages(messages, edits).map((g) => [
      g.key,
      g.title,
      g.versions.map((v) => v.editId ?? v.messageId),
    ]);

  it('puts a version of the user after the last message there was', () => {
    const messages = [answer('a1', page('A', '1')), answer('a2', page('A', '2'))];
    expect(order(messages, [edit('e1', {}), edit('e2', { after: 'a2' })])).toEqual([
      ['html:a', 'A', ['a1', 'e1', 'a2', 'e2']],
    ]);
    // That message was asked again: the new answer is newer than the edit.
    expect(order(messages, [edit('e1', { after: 'gone' })])).toEqual([
      ['html:a', 'A', ['a1', 'e1', 'a2']],
    ]);
  });

  it('goes on with the page after the user changed its title', () => {
    const renamed = edit('e1', { code: page('B', 'x') });
    const messages = [answer('a1', page('A', '1')), answer('a2', page('B', '2'))];
    expect(order(messages, [renamed])).toEqual([['html:a', 'B', ['a1', 'e1', 'a2']]]);
  });

  it('leaves out versions of pages that are not there', () => {
    expect(order([answer('a1', page('A', '1'))], [edit('e1', { messageId: 'x' })])).toEqual([
      ['html:a', 'A', ['a1']],
    ]);
    const two = answer('a1', page('A', '1'), page('B', '1'));
    expect(order([two], [edit('e1', { key: 'html:z' })])).toEqual([
      ['html:a', 'A', ['a1']],
      ['html:b', 'B', ['a1']],
    ]);
  });

  it('keeps a version made when only the end of the chat was loaded', () => {
    const messages = [answer('a1', page('A', '1')), answer('a2', page('B', '2'))];
    const renamed = edit('e1', { code: page('B', 'x') });
    const later = edit('e2', { messageId: 'a2', after: 'a2', key: 'html:b', code: page('B', 'y') });
    expect(order(messages, [renamed, later])).toEqual([['html:a', 'B', ['a1', 'e1', 'a2', 'e2']]]);
    expect(order(messages.slice(1), [renamed, later])).toEqual([['html:b', 'B', ['a2', 'e2']]]);
  });

  it('counts going back to an older version as a new one, and a repeat as none', () => {
    const back = [answer('a1', page('A', '1')), answer('a2', page('A', '1'))];
    expect(order(back, [])).toEqual([['html:a', 'A', ['a1']]]);
    expect(order(back, [edit('e1', {})])).toEqual([['html:a', 'A', ['a1', 'e1', 'a2']]]);
  });
});

it('fences code that has fences itself', () => {
  const code = page('A', '```js\n1\n```');
  expect(findPages(fenced('html', code))).toMatchObject([{ code, closed: true }]);
});
