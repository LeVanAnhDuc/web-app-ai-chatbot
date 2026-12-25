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
import { limitErrorKey } from '@/hooks/useAdmin';
import type { LimitChange } from '@/requests/admin';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { isValidLimit } from '@/components/NumberField';

type Edited = Record<string, number | null>;

function without(edited: Edited, rows: readonly LimitChange[]): Edited {
  const left = { ...edited };
  for (const { modelId } of rows) delete left[modelId];
  return left;
}

/**
 * Unsaved numbers over the stored limits, saved in one request that names only the changed
 * models. `rows` may change at any time: a model left alone follows it. It must be the same
 * array for as long as nothing in it changes.
 */
export function useLimitEdits(
  rows: readonly LimitChange[],
  save: (changes: LimitChange[]) => Promise<void>,
) {
  const t = useTranslations('admin');
  const tAll = useTranslations();
  // Only what was typed: a model left alone follows what the server has.
  const [edited, setEdited] = useState<Edited>({});
  // What the request in flight carries.
  const [sending, setSending] = useState<LimitChange[] | null>(null);
  const busy = sending !== null;

  // A number the server has too is no edit any more, and must not outlive a later change of it.
  // Looked for once per `rows`, and again when `checked` is cleared. A row being saved is kept
  // until the request ends: what is saved for it is not settled.
  const [checked, setChecked] = useState<readonly LimitChange[] | null>(rows);
  if (checked !== rows) {
    setChecked(rows);
    const settled = rows.filter(
      ({ modelId, dailyTokens }) =>
        edited[modelId] === dailyTokens &&
        !sending?.some((change) => change.modelId === modelId),
    );
    setEdited(without(edited, settled));
  }

  const valueOf = ({ modelId, dailyTokens }: LimitChange) =>
    modelId in edited ? edited[modelId] : dailyTokens;
  const changes = rows
    .map((row) => ({ modelId: row.modelId, dailyTokens: valueOf(row) }))
    .filter((change, i) => change.dailyTokens !== rows[i].dailyTokens);
  const dirty = changes.length > 0;
  const valid = changes.every((change) => isValidLimit(change.dailyTokens));

  function edit({ modelId }: LimitChange, value: number | null) {
    setEdited((now) => ({ ...now, [modelId]: value }));
    setChecked(null);
  }

  async function submit() {
    if (busy || !dirty || !valid) return;
    setSending(changes);
    try {
      await save(changes);
      // Not by checking again: `rows` shows what was saved only a moment later.
      setEdited((now) =>
        without(
          now,
          changes.filter((change) => now[change.modelId] === change.dailyTokens),
        ),
      );
      toast.success(t('limitsSaved'));
    } catch (err) {
      // It may have been saved all the same, and `rows` read again meanwhile.
      setChecked(null);
      toast.error(tAll(limitErrorKey(err)));
    } finally {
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
