'use client';

import { ArrowUpIcon, SquareIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { MESSAGE_MAX } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { ComposerMenu, type ComposerMenuItem } from './composer-menu';

// 8 lines of the 26px message line height plus the 9px paddings (MASTER "Composer"), then
// the box scrolls.
const MAX_HEIGHT_PX = 8 * 26 + 2 * 9;

export interface ComposerProps {
  onSend(text: string): void;
  onStop(): void;
  streaming: boolean;
  /** No usable model: sending is off (stopping a running reply is not). */
  disabled: boolean;
  /** Under the box, right-aligned: the model picker. */
  belowSlot: ReactNode;
  /** Entries of the "+" menu. */
  menuItems: ComposerMenuItem[];
}

export function Composer({
  onSend,
  onStop,
  streaming,
  disabled,
  belowSlot,
  menuItems,
}: ComposerProps) {
  const t = useTranslations('chat');
  const [draft, setDraft] = useState('');
  const textarea = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [draft]);

  const text = draft.trim();
  const tooLong = text.length > MESSAGE_MAX;
  const canSend = !streaming && !disabled && text !== '' && !tooLong;
  const hintId = useId();

  function submit() {
    if (!canSend) return;
    onSend(text);
    setDraft('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || e.shiftKey) return;
    // An Enter that confirms an IME candidate (Vietnamese Telex/VNI, CJK) must not send:
    // Chrome sets isComposing, Safari/Android report keyCode 229 instead.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    submit();
  }

  // The pressed button can vanish (sent, stopped, answer finished): do not drop the focus on
  // <body>. Not on touch screens, where focusing the box would open the keyboard.
  const actionFocused = useRef(false);
  const showAction = streaming || text !== '';
  useLayoutEffect(() => {
    if (showAction || !actionFocused.current) return;
    actionFocused.current = false;
    if (!window.matchMedia?.('(pointer: coarse)').matches) textarea.current?.focus();
  }, [showAction]);

  return (
    <div>
      <div className="bg-surface border-input shadow-float focus-within:outline-ring mx-auto flex min-h-[58px] max-w-[760px] items-end gap-1 rounded-xl border p-1.5 focus-within:outline-2 focus-within:outline-offset-2">
        <ComposerMenu items={menuItems} onPicked={() => textarea.current?.focus()} />
        <div className="flex min-w-0 flex-1 items-start">
          <textarea
            ref={textarea}
            aria-label={t('composerLabel')}
            placeholder={t('composerPlaceholder')}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            aria-describedby={tooLong ? hintId : undefined}
            style={{ maxHeight: MAX_HEIGHT_PX }}
            className="min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-1 py-[9px] leading-[26px] outline-none"
          />
        </div>
        {showAction && (
          <Button
            type="button"
            size="icon"
            aria-label={t(streaming ? 'stop' : 'send')}
            disabled={!streaming && !canSend}
            onClick={streaming ? onStop : submit}
            onFocus={() => (actionFocused.current = true)}
            onBlur={() => (actionFocused.current = false)}
            className="rounded-full"
          >
            {streaming ? (
              <SquareIcon aria-hidden="true" className="fill-current" />
            ) : (
              <ArrowUpIcon aria-hidden="true" className="size-5" />
            )}
          </Button>
        )}
      </div>
      {tooLong && (
        <p id={hintId} className="text-destructive mx-auto mt-1 max-w-[760px] px-3 text-xs">
          {t('tooLong', { max: String(MESSAGE_MAX).replace(/\B(?=(\d{3})+(?!\d))/g, '.') })}
        </p>
      )}
      <div className="mx-auto mt-0.5 flex min-h-11 max-w-[760px] items-center justify-end">
        {belowSlot}
      </div>
    </div>
  );
}
