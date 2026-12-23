import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import type { ChatMessage } from '@/lib/chat-transport';
import { ComparePair } from './compare-pair';

// jsdom has no layout: each answer is as tall as its text is long, and they are stacked.
const heightOf = (el: Element | null) => (el?.textContent ?? '').match(/x/g)?.length ?? 0;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    const all = [...document.querySelectorAll('[data-message-id]')];
    const at = all.indexOf(this);
    return at === -1 ? 0 : all.slice(0, at).reduce((sum, el) => sum + heightOf(el), 0);
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
});
afterEach(() => vi.restoreAllMocks());

const answer = (id: string, length: number, picked: boolean | null = null): ChatMessage => ({
  id,
  role: 'assistant',
  parts: [{ type: 'text', text: 'x'.repeat(length) }],
  metadata: { modelId: id, status: 'complete', compare: { id: 'c1', picked } },
});

function view(l: ChatMessage, r: ChatMessage) {
  const other = { l, r }[l.metadata?.compare?.picked ? 'l' : 'r'];
  return (
    <NextIntlClientProvider locale="vi" messages={messages}>
      <div data-chat-scroller>
        <ComparePair
          answers={[l, r]}
          models={[]}
          pickable
          running={false}
          picking={null}
          onPick={vi.fn()}
          picked={
            <article data-message-id={other.id}>
              {other.parts.map((p) => (p.type === 'text' ? p.text : ''))}
            </article>
          }
        />
      </div>
    </NextIntlClientProvider>
  );
}
const scroller = () => document.querySelector<HTMLElement>('[data-chat-scroller]')!;

describe('ComparePair: the place of the reader, answers stacked on a phone', () => {
  it('stays in the second answer while the first one grows above it', () => {
    const { rerender } = render(view(answer('l', 300), answer('r', 500)));
    scroller().scrollTop = 350;
    rerender(view(answer('l', 420), answer('r', 510)));
    expect(scroller().scrollTop).toBe(470);
  });

  it('stays in the first answer while it grows itself', () => {
    const { rerender } = render(view(answer('l', 900), answer('r', 500)));
    scroller().scrollTop = 200;
    rerender(view(answer('l', 950), answer('r', 510)));
    expect(scroller().scrollTop).toBe(200);
  });

  it('stays at the picked answer when a long one above it collapses', () => {
    const { rerender } = render(view(answer('l', 2000), answer('r', 500)));
    scroller().scrollTop = 2100;
    rerender(view(answer('l', 2000, false), answer('r', 500, true)));
    expect(scroller().scrollTop).toBe(100);
  });

  it('does not move when the answer above is picked', () => {
    const { rerender } = render(view(answer('l', 2000), answer('r', 500)));
    scroller().scrollTop = 1700;
    rerender(view(answer('l', 2000, true), answer('r', 500, false)));
    expect(scroller().scrollTop).toBe(1700);
  });
});
