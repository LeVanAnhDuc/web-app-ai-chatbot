import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@/libs/chatTransport';
import { collectArtifacts, fileName, locateArtifact, previewDocument } from './artifacts';

const page = (title: string, body: string) =>
  `<!doctype html>\n<html><head><title>${title}</title></head><body>${body}</body></html>`;
const answer = (
  id: string,
  text: string,
  role: 'assistant' | 'user' = 'assistant',
): ChatMessage => ({
  id,
  role,
  parts: [{ type: 'text', text }],
});
const fence = (code: string) => `\`\`\`html\n${code}\n\`\`\``;

describe('collectArtifacts', () => {
  it('groups versions by title and leaves out what the user wrote and repeats', () => {
    const found = collectArtifacts([
      answer('1', fence(page('Q', 'pasted')), 'user'),
      answer('2', fence(page('A', 'one'))),
      answer('3', `${fence(page('B', 'x'))}\n${fence(page('A', 'two'))}`),
      answer('4', fence(page('A', 'two'))),
      answer('5', fence(page('A', 'one'))),
    ]);
    expect(found.map((a) => [a.title, a.versions.length])).toEqual([
      ['A', 3],
      ['B', 1],
    ]);
    expect(locateArtifact(found, `${page('A', 'two')}\n`)).toMatchObject({ version: 1 });
    // The first version was written again after the second: each answer has its own.
    expect(locateArtifact(found, page('A', 'one'), '2')).toMatchObject({ version: 0 });
    expect(locateArtifact(found, page('A', 'one'), '5')).toMatchObject({ version: 2 });
    expect(locateArtifact(found, 'const a = 1;')).toBeNull();
  });
});

describe('previewDocument', () => {
  it('puts the policy and the helpers before everything of the page', () => {
    const html = previewDocument('html', `<!-- a --><!DOCTYPE html>\n<script>evil()</script>`);
    expect(html).toMatch(
      /^<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/,
    );
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('evil()'));
    expect(html.match(/<!doctype/gi)).toHaveLength(1);
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain('img-src data: blob:;');
  });

  it('shows a drawing without its XML declaration', () => {
    const html = previewDocument('svg', '<?xml version="1.0"?><svg></svg>');
    expect(html).not.toContain('<?xml');
    expect(html).toContain('<svg></svg>');
  });
});

describe('fileName', () => {
  it.each([
    ['Quán cà phê Đà Lạt!', 'html', 'quan-ca-phe-da-lat.html'],
    ['', 'svg', 'hinh.svg'],
    ['../../日本', 'html', 'trang.html'],
  ] as const)('%s', (title, kind, name) => {
    expect(fileName({ title, kind })).toBe(name);
  });
});
