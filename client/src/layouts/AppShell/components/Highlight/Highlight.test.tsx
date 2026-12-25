import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Highlight } from './index';

function show(text: string, matches: [number, number][]) {
  const { container } = render(<Highlight text={text} matches={matches} />);
  return {
    text: container.textContent,
    marks: [...container.querySelectorAll('mark')].map((m) => m.textContent),
    container,
  };
}

describe('Highlight', () => {
  it('marks the ranges and keeps the whole text', () => {
    const r = show('Cấu hình ESLint cho React', [
      [0, 3],
      [20, 25],
    ]);
    expect(r.marks).toEqual(['Cấu', 'React']);
    expect(r.text).toBe('Cấu hình ESLint cho React');
  });

  it('renders markup in the text as text', () => {
    const r = show('<img src=x onerror=alert(1)>', [[1, 4]]);
    expect(r.container.querySelector('img')).toBeNull();
    expect(r.text).toBe('<img src=x onerror=alert(1)>');
  });

  it('ignores ranges outside the text or out of order', () => {
    expect(
      show('abc', [
        [1, 2],
        [0, 2],
        [2, 9],
      ]).text,
    ).toBe('abc');
    expect(show('abc', []).marks).toEqual([]);
  });
});
