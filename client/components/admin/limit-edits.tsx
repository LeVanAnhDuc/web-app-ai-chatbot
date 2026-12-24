'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { limitErrorKey, type LimitChange } from '@/lib/admin';
import { useLeaveGuard } from '@/lib/use-leave-guard';
import { isValidLimit } from './number-field';

/**
 * Unsaved numbers over the stored limits, saved in one request that names only the changed
 * models. `rows` may change at any time: a model left alone follows it.
 */
export function useLimitEdits(
  rows: readonly LimitChange[],
  save: (changes: LimitChange[]) => Promise<void>,
) {
  const t = useTranslations('admin');
  const tAll = useTranslations();
  // Only what was typed: a model left alone follows what the server has.
  const [edited, setEdited] = useState<Record<string, number | null>>({});
  // What the request in flight carries.
  const [sending, setSending] = useState<LimitChange[] | null>(null);
  const busy = sending !== null;

  const valueOf = ({ modelId, dailyTokens }: LimitChange) =>
    modelId in edited ? edited[modelId] : dailyTokens;
  const changes = rows
    .map((row) => ({ modelId: row.modelId, dailyTokens: valueOf(row) }))
    .filter((change, i) => change.dailyTokens !== rows[i].dailyTokens);
  const dirty = changes.length > 0;
  const valid = changes.every((change) => isValidLimit(change.dailyTokens));

  function edit({ modelId, dailyTokens }: LimitChange, value: number | null) {
    setEdited((now) => {
      const next = { ...now, [modelId]: value };
      // Back to the saved number is no edit, and must not outlive a later change of it. A row
      // being saved is kept until the request ends: what is saved for it is not settled.
      if (value === dailyTokens && !sending?.some((c) => c.modelId === modelId)) {
        delete next[modelId];
      }
      return next;
    });
  }

  async function submit() {
    if (busy || !dirty || !valid) return;
    setSending(changes);
    let sent = false;
    try {
      await save(changes);
      sent = true;
      toast.success(t('limitsSaved'));
    } catch (err) {
      toast.error(tAll(limitErrorKey(err)));
    } finally {
      // Of the rows just sent, forget those that now say what is saved.
      setEdited((now) => {
        const left = { ...now };
        for (const { modelId, dailyTokens } of changes) {
          const stored = sent
            ? dailyTokens
            : rows.find((row) => row.modelId === modelId)?.dailyTokens;
          if (left[modelId] === stored) delete left[modelId];
        }
        return left;
      });
      setSending(null);
    }
  }

  return { valueOf, edit, reset: () => setEdited({}), submit, busy, dirty, valid };
}

/** The form around the limits: its buttons, and the question before unsaved ones are lost. */
export function LimitEditsForm({
  edits: { submit, reset, busy, dirty, valid },
  children,
}: {
  edits: ReturnType<typeof useLimitEdits>;
  children: ReactNode;
}) {
  const t = useTranslations('admin');
  const guard = useLeaveGuard(dirty);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {children}
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={!dirty || busy} onClick={reset}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={!dirty || !valid || busy}>
          {t('saveLimits')}
        </Button>
      </div>

      <AlertDialog open={guard.asking} onOpenChange={(open) => !open && guard.stay()}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('leaveTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('leaveBody')}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('stay')}</AlertDialogCancel>
            <AlertDialogAction onClick={guard.leave}>{t('leave')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
