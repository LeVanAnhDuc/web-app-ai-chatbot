'use client';

import { CircleAlertIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { FieldErrorCode } from '@ai-chatbot/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/libs/api';
import { apiErrorKey, errorKey } from '@/libs/errorMessage';

export type FieldErrors = Record<string, FieldErrorCode | undefined>;

/**
 * A dialog that holds one form. Mount it to open it, so every opening starts fresh. It
 * closes once `onSubmit` is done; when that throws it stays, with everything typed, and
 * says why.
 */
export function FormDialog({
  title,
  submitLabel,
  disabled = false,
  validate,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  submitLabel: string;
  disabled?: boolean;
  /** The wrong fields by name; anything here keeps the form from being sent. */
  validate?(): FieldErrors;
  onSubmit(): Promise<void>;
  onClose(): void;
  children(errors: FieldErrors): ReactNode;
}) {
  const t = useTranslations('projects');
  const tAll = useTranslations();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<ReturnType<typeof apiErrorKey> | null>(null);

  /** True when a field of this form is wrong; the first one takes the focus. */
  function show(found: FieldErrors): boolean {
    setErrors(found);
    const fields = [...(form.current?.querySelectorAll<HTMLElement>('[name]') ?? [])];
    const first = fields.find((el) => found[el.getAttribute('name') ?? '']);
    first?.focus();
    return first !== undefined;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || disabled) return;
    setFailure(null);
    if (show(validate?.() ?? {})) return;
    setBusy(true);
    try {
      await onSubmit();
    } catch (err) {
      setBusy(false);
      const fields = err instanceof ApiError ? err.body?.fields : undefined;
      if (!fields || !show(fields as FieldErrors)) setFailure(apiErrorKey(err));
      return;
    }
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto min-[700px]:p-6"
        // A stray click beside the dialog must not throw away what was typed.
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogTitle className="mb-3.5">{title}</DialogTitle>
        <form
          ref={form}
          onSubmit={(e) => void submit(e)}
          noValidate
          className="flex flex-col gap-3.5"
        >
          {children(errors)}
          {failure && (
            <p role="alert" className="text-destructive text-sm">
              {tAll(failure)}
            </p>
          )}
          <div className="mt-1 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={busy || disabled}>
              {submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Label, control and the line under it: the error, else the hint, and a counter. */
export function TextField({
  name,
  label,
  value,
  onChange,
  multiline = false,
  readOnly = false,
  address = false,
  error,
  errorText,
  hint,
  counter,
}: {
  name: string;
  label: string;
  value: string;
  onChange(value: string): void;
  multiline?: boolean;
  readOnly?: boolean;
  /** Holds a web address, not words. */
  address?: boolean;
  error?: FieldErrorCode;
  /** Instead of the usual sentence for `error`. */
  errorText?: string;
  hint?: string;
  counter?: string;
}) {
  const tAll = useTranslations();
  const id = useId();
  const note = error ? (errorText ?? tAll(errorKey(error))) : hint;
  const props = {
    id,
    name,
    value,
    readOnly,
    autoComplete: 'off',
    ...(address && { inputMode: 'url' as const, autoCapitalize: 'none', spellCheck: false }),
    'aria-invalid': error ? (true as const) : undefined,
    'aria-describedby':
      [note && `${id}-note`, counter && `${id}-count`].filter(Boolean).join(' ') || undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  return (
    <div>
      <Label htmlFor={id} className="mb-1.5">
        {label}
      </Label>
      {multiline ? (
        <Textarea {...props} className="max-h-[40dvh]" />
      ) : (
        <Input {...props} className="h-12 px-3.5" />
      )}
      {(note || counter) && (
        <div className="text-muted-foreground mt-1.5 flex justify-between gap-3 text-xs">
          <span className={error && 'text-destructive flex gap-1.5'}>
            {error && <CircleAlertIcon aria-hidden="true" className="mt-px size-3.5 flex-none" />}
            {note && <span id={`${id}-note`}>{note}</span>}
          </span>
          {counter && (
            <span id={`${id}-count`} className="shrink-0">
              {counter}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
