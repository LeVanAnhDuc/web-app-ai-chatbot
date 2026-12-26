import { describe, expect, it } from 'vitest';
import { webPages } from './web';

describe('webPages', () => {
  it('reads search results and a page that was read', () => {
    expect(
      webPages(
        'Title: Giá vàng\nURL: https://a.vn/x\nPublished: 2026\nHighlights:\nURL: javascript:alert(1)\n\nTitle: \nURL: http://b.vn\n\n# Trang C\nURL: https://c.vn/\n\nchữ',
      ),
    ).toEqual([
      { title: 'Giá vàng', url: 'https://a.vn/x' },
      { title: 'http://b.vn', url: 'http://b.vn' },
      { title: 'Trang C', url: 'https://c.vn/' },
    ]);
  });
});
