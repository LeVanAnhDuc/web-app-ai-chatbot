import { parseCustomUrl } from './custom-url.js';

const PREFIX = 'https://app.example/';

describe('parseCustomUrl', () => {
  it.each([
    ['https://app.example/mcp', 'https://app.example/mcp'],
    ['  https://app.example/mcp \n', 'https://app.example/mcp'],
    ['HTTPS://App.Example:443/MCP', 'https://app.example/MCP'],
    ['https://app.example', 'https://app.example/'],
    [
      'https://app.example:8443/mcp?team=a%20b',
      'https://app.example:8443/mcp?team=a%20b',
    ],
    // Nothing tells the user here that an address is internal: it is only not reached.
    ['https://10.0.0.1/mcp', 'https://10.0.0.1/mcp'],
  ])('takes %j as %s', (input, href) => {
    expect(parseCustomUrl(input)).toBe(href);
    // What is stored is compared with what is typed the next time.
    expect(parseCustomUrl(href)).toBe(href);
  });

  it.each([
    '',
    '   ',
    'app.example/mcp',
    'http://app.example/mcp',
    'ftp://app.example/mcp',
    'blob:https://app.example/mcp',
    'https://',
    'https://user@app.example/mcp',
    'https://user:pass@app.example/mcp',
    'https://:pass@app.example/mcp',
    'https://app.example/mcp#part',
    'https://app.example/mcp#',
  ])('refuses %j', (input) => {
    expect(parseCustomUrl(input)).toBeNull();
  });

  it('takes 2 000 characters, not one more', () => {
    const longest = PREFIX.padEnd(2_000, 'a');
    expect(parseCustomUrl(` ${longest} `)).toBe(longest);
    expect(parseCustomUrl(`${longest}a`)).toBeNull();
  });

  // The unique index of the database cannot hold an address of any length.
  it('counts the characters of the normalised address', () => {
    expect(parseCustomUrl(PREFIX + 'ế'.repeat(500))).toBeNull();
  });
});
