import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@/libs/chatTransport';
import { webSources } from './webSources';

const page = (n: number) => `Title: Trang ${n}\nURL: https://a.vn/${n}\nHighlights:\nx`;
const result = (output: string, pluginId = 'web') => ({
  type: 'dynamic-tool',
  toolName: 'web_search',
  toolCallId: output.slice(0, 20),
  state: 'output-available',
  input: {},
  output,
  toolMetadata: { pluginId, plugin: 'x', label: 'y', access: 'read' },
});
const answer = (text: string, ...parts: object[]) =>
  ({
    id: 'a',
    role: 'assistant',
    parts: [...parts, { type: 'text', text }],
  }) as unknown as ChatMessage;
const seven = result([1, 2, 3, 4, 5, 6, 7].map(page).join('\n\n'));
const urls = (m: ChatMessage) => webSources(m).map((p) => p.url);

describe('webSources', () => {
  it('gives the pages the answer links to, once each', () => {
    const again = result(page(2), 'web');
    expect(
      urls(answer('Theo [báo](https://a.vn/2) và https://a.vn/6.', seven, { ...again })),
    ).toEqual(['https://a.vn/2', 'https://a.vn/6']);
  });
  it('does not take a longer address for a shorter one', () => {
    const two = result(`${page(1)}\n\n${page(12)}`);
    expect(urls(answer('[b](https://a.vn/12)', two))).toEqual(['https://a.vn/12']);
  });
  it('gives the first five when nothing is linked', () => {
    expect(urls(answer('Không dẫn', seven))).toHaveLength(5);
  });
  it('gives none without a search, or for what an app returned', () => {
    expect(urls(answer('https://a.vn/1'))).toEqual([]);
    expect(urls(answer('https://a.vn/1', result(page(1), 'p1')))).toEqual([]);
  });
});
