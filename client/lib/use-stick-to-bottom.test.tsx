import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useStickToBottom } from './use-stick-to-bottom';

function Harness({ dep, extra }: { dep: number; extra?: string }) {
  const { ref, atBottom, scrollToBottom } = useStickToBottom(dep, extra);
  return (
    <div>
      <div ref={ref} data-testid="scroller" />
      <span data-testid="state">{atBottom ? 'bottom' : 'away'}</span>
      <button onClick={scrollToBottom}>down</button>
    </div>
  );
}

function layout(el: HTMLElement, o: { scrollHeight: number; clientHeight: number }) {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: o.scrollHeight });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: o.clientHeight });
}

describe('useStickToBottom', () => {
  it('follows new content while at the bottom', () => {
    const { rerender } = render(<Harness dep={0} />);
    const el = screen.getByTestId('scroller');
    layout(el, { scrollHeight: 1000, clientHeight: 400 });
    rerender(<Harness dep={1} />);
    expect(el.scrollTop).toBe(1000);
  });

  it('re-pins when only the extra dependency (status / error panel) changes', () => {
    const { rerender } = render(<Harness dep={0} extra="a" />);
    const el = screen.getByTestId('scroller');
    layout(el, { scrollHeight: 1200, clientHeight: 400 });
    rerender(<Harness dep={0} extra="b" />);
    expect(el.scrollTop).toBe(1200);
  });

  it('stops following once the user scrolls up and reports it', () => {
    const { rerender } = render(<Harness dep={0} />);
    const el = screen.getByTestId('scroller');
    layout(el, { scrollHeight: 1000, clientHeight: 400 });
    el.scrollTop = 100;
    fireEvent.scroll(el);
    expect(screen.getByTestId('state')).toHaveTextContent('away');

    layout(el, { scrollHeight: 1400, clientHeight: 400 });
    rerender(<Harness dep={1} />);
    expect(el.scrollTop).toBe(100);
  });

  it('scrollToBottom jumps and re-sticks', () => {
    render(<Harness dep={0} />);
    const el = screen.getByTestId('scroller');
    layout(el, { scrollHeight: 1000, clientHeight: 400 });
    el.scrollTop = 0;
    fireEvent.scroll(el);
    act(() => screen.getByText('down').click());
    expect(el.scrollTop).toBe(1000);
    fireEvent.scroll(el);
    expect(screen.getByTestId('state')).toHaveTextContent('bottom');
  });
});
