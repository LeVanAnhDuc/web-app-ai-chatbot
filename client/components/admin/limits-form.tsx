'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { ProviderDot } from '@/components/chat/provider-dot';
import { LoadState } from '@/components/settings/load-state';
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
import { Label } from '@/components/ui/label';
import {
  isAccessLost,
  limitErrorKey,
  useAdminLimits,
  useSaveAdminLimits,
  type AdminLimits,
} from '@/lib/admin';
import { useLeaveGuard } from '@/lib/use-leave-guard';
import { AccessLost } from './access-lost';
import { isValidLimit, NumberField } from './number-field';

export function LimitsForm() {
  const t = useTranslations('admin');
  const query = useAdminLimits();
  if (isAccessLost(query.error)) return <AccessLost />;
  if (query.data === undefined) {
    return (
      <LoadState
        failed={query.isError && !query.isFetching}
        message={t('limitsLoadFailed')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <Form saved={query.data} />;
}

function Form({ saved: { limits, customAccounts } }: { saved: AdminLimits }) {
  const t = useTranslations('admin');
  const tAll = useTranslations();
  const save = useSaveAdminLimits();
  const id = useId();
  // Only what was typed: a model left alone follows what the server has.
  const [edited, setEdited] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);

  const valueOf = (modelId: string, stored: number | null) =>
    modelId in edited ? edited[modelId] : stored;
  const changes = limits
    .map((row) => ({
      modelId: row.modelId,
      dailyTokens: valueOf(row.modelId, row.dailyTokens),
    }))
    .filter((change, i) => change.dailyTokens !== limits[i].dailyTokens);
  const dirty = changes.length > 0;
  const valid = changes.every((change) => isValidLimit(change.dailyTokens));
  const guard = useLeaveGuard(dirty);

  function edit({ modelId, dailyTokens }: AdminLimits['limits'][number], value: number | null) {
    setEdited((now) => {
      const next = { ...now, [modelId]: value };
      // Back to the saved number is no edit, and must not outlive a later change of it.
      // Not while saving: the saved number is about to become the one that was sent.
      if (value === dailyTokens && !busy) delete next[modelId];
      return next;
    });
  }

  async function submit() {
    if (busy || !dirty || !valid) return;
    setBusy(true);
    try {
      await save(changes);
      // Forget what was sent, unless more was typed while it was being saved.
      setEdited((now) => {
        const left = { ...now };
        for (const { modelId, dailyTokens } of changes) {
          if (left[modelId] === dailyTokens) delete left[modelId];
        }
        return left;
      });
      toast.success(t('limitsSaved'));
    } catch (err) {
      toast.error(tAll(limitErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2 className="mb-2.5 text-sm font-semibold">{t('limitsHeading')}</h2>
      <div className="border-border bg-surface divide-border divide-y rounded-md border">
        {limits.map((row) => (
          <div
            key={row.modelId}
            className="grid gap-2.5 px-4 py-3.5 min-[700px]:grid-cols-[1fr_260px] min-[700px]:items-center"
          >
            <Label htmlFor={`${id}-${row.modelId}`} className="gap-2">
              <ProviderDot provider={row.provider} className="size-2.5" />
              {row.label}
            </Label>
            <NumberField
              id={`${id}-${row.modelId}`}
              unit={t('unit')}
              value={valueOf(row.modelId, row.dailyTokens)}
              onChange={(value) => edit(row, value)}
            />
          </div>
        ))}
      </div>
      <p className="text-muted-foreground mx-0.5 mt-2 text-xs">
        {t('limitsHint', { count: customAccounts })}
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={!dirty || busy}
          onClick={() => setEdited({})}
        >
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
