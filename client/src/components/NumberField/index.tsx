'use client';

import { useTranslations } from 'next-intl';
import {
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type ComponentProps,
  type KeyboardEvent,
} from 'react';
import { LIMIT_TOKENS_MAX } from '@ai-chatbot/shared';
import { Input } from '@/components/ui/input';
import { useFormats } from '@/hooks/useFormats';
import { cn } from '@/libs/utils';

/** Longer than any limit, short enough to stay an exact number. */
const MAX_DIGITS = 12;
/** What a paste or a drop may be: plain digits, or thousands groups split by all dots or all commas. */
const PASTEABLE = /^(?:\d+|[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*)$/;

export function isValidLimit(value: number | null): boolean {
  return value === null || value <= LIMIT_TOKENS_MAX;
}

const digitsIn = (text: string) => text.replace(/\D/g, '').length;

/** Where the caret goes in grouped text to have `count` digits before it. */
function caretAfter(text: string, count: number): number {
  let at = 0;
  for (let seen = 0; at < text.length && seen < count; at++) {
    if (/\d/.test(text[at]!)) seen++;
  }
  return at;
}

type NumberFieldProps = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'id' | 'type'> & {
  id: string;
  /** null is an empty box: no limit. */
  value: number | null;
  onChange(value: number | null): void;
  /** Shown after the box, and read as part of its description. */
  unit?: string;
};

/** A limit input: whole numbers, grouped the way of the language while typing. */
export function NumberField({
  id,
  value,
  onChange,
  unit,
  className,
  'aria-describedby': describedByToo,
  onKeyDown,
  onPaste,
  onDrop,
  onBlur,
  ...props
}: NumberFieldProps) {
  const t = useTranslations('errors');
  const { formatCount, separator } = useFormats();
  // The text while editing: it keeps leading zeros, so that the first digit can be replaced.
  const [draft, setDraft] = useState<{ text: string; value: number | null } | null>(null);
  // A number set from outside replaces what was being edited.
  if (draft && draft.value !== value) setDraft(null);
  const text = draft?.value === value ? draft.text : value === null ? '' : formatCount(value);
  const invalid = !isValidLimit(value);
  const describedBy = [describedByToo, unit && `${id}-unit`, invalid && `${id}-error`]
    .filter(Boolean)
    .join(' ');

  /** Takes `raw` as the new content of the box, with the caret at `caret` in it. */
  function apply(input: HTMLInputElement, raw: string, caret: number) {
    const digits = raw.replaceAll(separator, '');
    if (!/^\d*$/.test(digits) || digits.length > MAX_DIGITS) {
      // Put the text back, with the caret where it was before the refused characters.
      const before = Math.max(0, caret - (raw.length - text.length));
      input.value = text;
      input.setSelectionRange(before, before);
      return;
    }
    const next = digits === '' ? null : Number(digits);
    const grouped = formatCount(digits);
    const at = caretAfter(grouped, digitsIn(raw.slice(0, caret)));
    input.value = grouped;
    input.setSelectionRange(at, at);
    setDraft({ text: grouped, value: next });
    onChange(next);
  }

  function change(e: ChangeEvent<HTMLInputElement>) {
    const { value: raw, selectionStart } = e.target;
    apply(e.target, raw, selectionStart ?? raw.length);
  }

  /** A pasted "1.5" must be refused, not read as 15. */
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    onPaste?.(e);
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').trim();
    if (!PASTEABLE.test(pasted)) return;
    const input = e.currentTarget;
    const digits = pasted.replace(/[.,]/g, '');
    const start = input.selectionStart ?? text.length;
    const end = input.selectionEnd ?? start;
    apply(input, text.slice(0, start) + digits + text.slice(end), start + digits.length);
  }

  /** Deleting a separator would change nothing, so step over it and delete the digit. */
  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(e);
    const input = e.currentTarget;
    const { selectionStart: start, selectionEnd: end } = input;
    if (start === null || start !== end) return;
    if (e.key === 'Backspace' && input.value[start - 1] === separator) {
      input.setSelectionRange(start - 1, start - 1);
    } else if (e.key === 'Delete' && input.value[start] === separator) {
      input.setSelectionRange(start + 1, start + 1);
    }
  }

  return (
    <div className={cn('min-w-0', className)}>
      <div className="flex items-center gap-2.5">
        <Input
          {...props}
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onChange={change}
          onKeyDown={keyDown}
          onPaste={paste}
          onDrop={(e) => {
            onDrop?.(e);
            if (!PASTEABLE.test(e.dataTransfer.getData('text').trim())) e.preventDefault();
          }}
          onBlur={(e) => {
            setDraft(null);
            onBlur?.(e);
          }}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy || undefined}
        />
        {unit && (
          <span id={`${id}-unit`} className="text-muted-foreground text-sm whitespace-nowrap">
            {unit}
          </span>
        )}
      </div>
      {invalid && (
        <p id={`${id}-error`} className="text-destructive mt-1.5 text-xs">
          {t('LIMIT_INVALID')}
        </p>
      )}
    </div>
  );
}
