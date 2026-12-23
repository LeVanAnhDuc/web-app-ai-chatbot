'use client';

import { SendHorizontalIcon, SquareIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { MESSAGE_MAX } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';

// 8 lines of the 26px message line height (MASTER "Composer"), then the box scrolls.
const MAX_HEIGHT_PX = 8 * 26;

export interface ComposerHandle {
  focus(): void;
  /** Returns unsent text to the box, in front of anything typed meanwhile, and focuses it. */
  putBack(text: string): void;
}

export interface ComposerProps {
  ref?: Ref<ComposerHandle>;
  onSend(text: string): void;
  onStop(): void;
  streaming: boolean;
  /** No usable model: sending is off (stopping a running reply is not). */
  disabled: boolean;
  pickerSlot: ReactNode;
}

export function Composer({
  ref,
  onSend,
  onStop,
  streaming,
  disabled,
  pickerSlot,
}: ComposerProps) {
  const t = useTranslations('chat');
  const [draft, setDraft] = useState('');
  const textarea = useRef<HTMLTextAreaElement | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => textarea.current?.focus(),
      putBack: (text) => {
        setDraft((typed) => (typed.trim() === '' ? text : `${text}\n\n${typed}`));
        textarea.current?.focus();
      },
    }),
    [],
  );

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

  return (
    <div className="bg-surface border-input shadow-float focus-within:outline-ring mx-auto flex max-w-[760px] flex-col rounded-xl border py-2 pr-2 pl-4 focus-within:outline-2 focus-within:outline-offset-2">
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
        className="min-h-[26px] resize-none overflow-y-auto bg-transparent leading-[26px] outline-none"
      />
      {tooLong && (
        <p id={hintId} className="text-destructive text-xs">
          {t('tooLong', { max: String(MESSAGE_MAX).replace(/\B(?=(\d{3})+(?!\d))/g, '.') })}
        </p>
      )}
      <div className="mt-1 flex items-center justify-between">
        <div className="hidden min-[700px]:block">{pickerSlot}</div>
        {streaming ? (
          <Button
            type="button"
            size="icon"
            aria-label={t('stop')}
            onClick={onStop}
            className="ml-auto rounded-full"
          >
            <SquareIcon aria-hidden="true" className="fill-current" />
          </Button>
        ) : (
          <Button
            type="button"
            size="icon"
            aria-label={t('send')}
            disabled={!canSend}
            onClick={submit}
            className="ml-auto rounded-full"
          >
            <SendHorizontalIcon aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}
