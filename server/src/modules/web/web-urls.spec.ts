import { describe, expect, it } from 'vitest';
import { typedWebUrls, webUrlKey } from './web-urls.js';

describe('webUrlKey', () => {
  it('is the same for spellings of one address', () => {
    const key = webUrlKey('https://www.A.vn/x/?q=1#top');
    expect(key).toBe('a.vn/x?q=1');
    expect(webUrlKey('http://a.vn/x?q=1')).toBe(key);
    expect(webUrlKey('https://a.vn/x?q=2')).not.toBe(key);
  });
  it.each(['file:///etc/passwd', 'a.vn', 'https://user:pw@a.vn', 'https://'])(
    'refuses %s',
    (url) => {
      expect(webUrlKey(url)).toBeNull();
    },
  );
});

describe('typedWebUrls', () => {
  it('finds addresses with and without https', () => {
    expect(
      typedWebUrls(
        'Đọc https://a.vn/b?c=1, rồi (vnexpress.net/tin). Thư: me@x.vn',
      ),
    ).toEqual(['https://a.vn/b?c=1', 'https://vnexpress.net/tin']);
  });
  it('is quick with a long text', () => {
    const start = performance.now();
    typedWebUrls('a.'.repeat(10_000));
    typedWebUrls('a-'.repeat(10_000));
    expect(performance.now() - start).toBeLessThan(500);
  });
});
