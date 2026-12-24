'use client';

import { useTranslations } from 'next-intl';
import type { ChangeEvent, ComponentProps, KeyboardEvent } from 'react';
import { LIMIT_TOKENS_MAX } from '@ai-chatbot/shared';
import { Input } from '@/components/ui/input';
import { formatCount } from '@/lib/format-count';
import { cn } from '@/lib/utils';

/** Longer than any limit, short enough to stay an exact number. */
const MAX_DIGITS = 12;

export function isValidLimit(value: number | null): boolean {
  return value === null || value <= LIMIT_TOKENS_MAX;
}

const digitsIn = (text: string) => text.replace(/\D/g, '').length;

/** Where the caret goes in grouped text to have `count` digits before it. */
function caretAfter(text: string, count: number): number {
  let at = 0;
  for (let seen = 0; at < text.length && seen < count; at++) {
    if (text[at] !== '.') seen++;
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

/** A limit input: whole numbers, grouped the Vietnamese way while typing. */
export function NumberField({
  id,
  value,
  onChange,
  unit,
  className,
  onKeyDown,
  ...props
}: NumberFieldProps) {
  const t = useTranslations('errors');
  const text = value === null ? '' : formatCount(value);
  const invalid = !isValidLimit(value);
  const describedBy = [unit && `${id}-unit`, invalid && `${id}-error`].filter(Boolean).join(' ');

  function change(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const raw = input.value;
    const caret = input.selectionStart ?? raw.length;
    const digits = raw.replace(/\./g, '');
    if (!/^\d*$/.test(digits) || digits.length > MAX_DIGITS) {
      // Put the text back, with the caret where it was before the refused characters.
      const before = Math.max(0, caret - (raw.length - text.length));
      input.value = text;
      input.setSelectionRange(before, before);
      return;
    }
    const next = digits === '' ? null : Number(digits);
    const grouped = next === null ? '' : formatCount(next);
    // Leading zeros are dropped, so they no longer count towards the caret.
    const dropped = digits.length - digitsIn(grouped);
    const at = caretAfter(grouped, Math.max(0, digitsIn(raw.slice(0, caret)) - dropped));
    input.value = grouped;
    input.setSelectionRange(at, at);
    onChange(next);
  }

  /** Deleting a separator would change nothing, so step over it and delete the digit. */
  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(e);
    const input = e.currentTarget;
    const { selectionStart: start, selectionEnd: end } = input;
    if (start === null || start !== end) return;
    if (e.key === 'Backspace' && input.value[start - 1] === '.') {
      input.setSelectionRange(start - 1, start - 1);
    } else if (e.key === 'Delete' && input.value[start] === '.') {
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
