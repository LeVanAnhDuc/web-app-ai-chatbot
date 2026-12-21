import { act, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { AuthPreview } from './auth-preview';
import { totalDuration, type PreviewMessage } from './preview-timeline';

function mockReducedMotion(reduce: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onchange: null,
  }));
}

function renderPreview() {
  return render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <AuthPreview />
    </NextIntlClientProvider>,
  );
}

const script = messages.authPreview.messages as PreviewMessage[];

describe('AuthPreview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is aria-hidden', () => {
    mockReducedMotion(false);
    const { container } = renderPreview();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('under prefers-reduced-motion renders all 5 messages at once and schedules no timers', () => {
    mockReducedMotion(true);
    const { container } = renderPreview();
    expect(container.querySelectorAll('[data-role]')).toHaveLength(5);
    expect(container.querySelectorAll('[data-role="user"]')).toHaveLength(2);
    for (const m of script) {
      expect(container.textContent).toContain(m.text);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('with motion allowed starts with only the first user bubble', () => {
    mockReducedMotion(false);
    const { container } = renderPreview();
    const items = container.querySelectorAll('[data-role]');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveAttribute('data-role', 'user');
    expect(container.textContent).toContain(script[0].text);
  });

  it('plays a turn: thinking dots, then words, then the model name', () => {
    mockReducedMotion(false);
    const { container } = renderPreview();
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(container.querySelectorAll('[data-role]')).toHaveLength(2);
    expect(container.querySelector('[data-typing]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1100 + 80);
    });
    expect(container.querySelector('[data-typing]')).toBeNull();
    const spoken = container.querySelector('[data-role="assistant"] p')!.textContent!;
    expect(spoken.length).toBeGreaterThan(0);
    expect(script[1].text.startsWith(spoken)).toBe(true);
    expect(spoken).not.toBe(script[1].text);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(container.textContent).toContain(script[1].text);
    expect(container.textContent).toContain(script[1].model);
  });

  it('after the whole script, hold and fade it restarts with one user bubble', () => {
    mockReducedMotion(false);
    const { container } = renderPreview();
    act(() => {
      vi.advanceTimersByTime(totalDuration(script) - 1);
    });
    expect(container.querySelectorAll('[data-role]')).toHaveLength(5);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    const items = container.querySelectorAll('[data-role]');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveAttribute('data-role', 'user');
  });

  it('clears every timer on unmount', () => {
    mockReducedMotion(false);
    const { unmount } = renderPreview();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
