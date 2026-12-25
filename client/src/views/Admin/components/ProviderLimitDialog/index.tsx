'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { limitErrorKey, useSaveProviderLimit } from '@/hooks/useAdmin';
import type { KeyLimit } from '@/requests/admin';
import { isValidLimit, NumberField } from '@/components/NumberField';

export type LimitTarget = KeyLimit & { modelId: string; label: string };

/** Edits the two numbers of a key's limit for one model. */
export function ProviderLimitDialog({
  open,
  target,
  onOpenChange,
  returnFocus,
}: {
  open: boolean;
  /** Stays after closing, so the dialog keeps its text while it fades out. */
  target: LimitTarget | null;
  onOpenChange(open: boolean): void;
  returnFocus(): void;
}) {
  const t = useTranslations('admin');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      {target && (
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto min-[700px]:p-6"
          // A stray click beside the dialog must not throw away what was typed.
          onInteractOutside={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            returnFocus();
          }}
        >
          <DialogTitle>{t('limitDialogTitle', { model: target.label })}</DialogTitle>
          <DialogDescription className="mt-1 mb-3.5">{t('limitDialogHint')}</DialogDescription>
          {/* Mounted with the content, so every opening starts from the current numbers. */}
          <LimitFields
            target={target}
            busy={busy}
            setBusy={setBusy}
            onDone={() => onOpenChange(false)}
          />
        </DialogContent>
      )}
    </Dialog>
  );
}

function LimitFields({
  target,
  busy,
  setBusy,
  onDone,
}: {
  target: LimitTarget;
  busy: boolean;
  setBusy(busy: boolean): void;
  onDone(): void;
}) {
  const t = useTranslations('admin');
  const tAll = useTranslations();
  const save = useSaveProviderLimit();
  const id = useId();
  const [draft, setDraft] = useState<KeyLimit>({
    requestsPerDay: target.requestsPerDay,
    tokensPerDay: target.tokensPerDay,
  });
  const [failure, setFailure] = useState<ReturnType<typeof limitErrorKey> | null>(null);
  const valid = isValidLimit(draft.requestsPerDay) && isValidLimit(draft.tokensPerDay);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !valid) return;
    setFailure(null);
    setBusy(true);
    try {
      await save(target.modelId, draft);
      onDone();
    } catch (err) {
      setFailure(limitErrorKey(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-3.5">
      {(['requestsPerDay', 'tokensPerDay'] as const).map((field) => (
        <div key={field}>
          <Label htmlFor={`${id}-${field}`} className="mb-1.5">
            {t(field)}
          </Label>
          <NumberField
            id={`${id}-${field}`}
            value={draft[field]}
            onChange={(value) => setDraft((d) => ({ ...d, [field]: value }))}
          />
        </div>
      ))}
      {failure && (
        <p role="alert" className="text-destructive text-sm">
          {tAll(failure)}
        </p>
      )}
      <div className="mt-1 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone} disabled={busy}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={busy || !valid}>
          {t('saveLimit')}
        </Button>
      </div>
    </form>
  );
}
