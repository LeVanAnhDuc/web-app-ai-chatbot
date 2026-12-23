'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, type RefObject } from 'react';
import { apiFetch } from './api';
import type { ChatMessage } from './chat-transport';
import type { MessagePage } from './older-messages';

/** `/c/<id>?m=<messageId>` opens a conversation at one message. */
const PARAM = 'm';
/** Matches the `jump-outline` animation in globals.css. */
const OUTLINE_MS = 2000;

export interface JumpOptions {
  id: string;
  /** Everything on screen, oldest first. */
  messages: ChatMessage[];
  scroller: RefObject<HTMLElement | null>;
  /** Scrolls there and stops following the end, so that the jump is not undone. */
  scrollToElement(el: HTMLElement): void;
  /** Puts the messages around `messageId` on screen; false when it cannot. */
  showAround(page: MessagePage, messageId: string): boolean;
  onFailed(): void;
}

/**
 * Scrolls to the message named in the URL, focuses and outlines it, then takes it out of
 * the URL so that opening the same search result again is a new jump.
 */
export function useJumpToMessage(options: JumpOptions) {
  const { id, messages } = options;
  const wanted = useSearchParams()?.get(PARAM) || null;
  const loaded = wanted !== null && messages.some((m) => m.id === wanted);
  const outline = useRef<{ el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null>(null);

  function clearOutline() {
    if (!outline.current) return;
    clearTimeout(outline.current.timer);
    outline.current.el.removeAttribute('data-jumped');
    outline.current = null;
  }

  const land = useEffectEvent((messageId: string) => {
    const el = options.scroller.current?.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (!el) return; // its edit box is open: already in front of the reader
    options.scrollToElement(el);
    el.focus({ preventScroll: true });
    clearOutline();
    el.setAttribute('data-jumped', '');
    outline.current = { el, timer: setTimeout(clearOutline, OUTLINE_MS) };
  });
  const show = useEffectEvent((page: MessagePage, messageId: string) =>
    options.showAround(page, messageId),
  );
  const fail = useEffectEvent(() => options.onFailed());

  useEffect(() => {
    if (wanted === null) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      // In a later task: on the first render this effect runs before the one in which Next
      // starts following native history calls, and it would keep the old search params.
      timer = setTimeout(() => {
        const url = new URL(window.location.href);
        url.searchParams.delete(PARAM);
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      }, 0);
    };
    if (loaded) {
      land(wanted);
      finish();
    } else {
      apiFetch<MessagePage & { aroundFound?: boolean }>(
        `/conversations/${encodeURIComponent(id)}?${new URLSearchParams({ around: wanted })}`,
      )
        .then((page) => {
          if (cancelled) return;
          // Once on screen, `loaded` turns true and this effect runs again to land on it.
          if (page.aroundFound && show(page, wanted)) return;
          fail();
          finish();
        })
        .catch(() => {
          if (cancelled) return;
          fail();
          finish();
        });
    }
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wanted, loaded, id]);

  useEffect(() => () => clearTimeout(outline.current?.timer), []);
}
