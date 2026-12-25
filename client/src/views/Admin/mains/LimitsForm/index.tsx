'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { ProviderDot } from '@/components/ProviderDot';
import { LoadState } from '@/components/LoadState';
import { Label } from '@/components/ui/label';
import { isAccessLost, useAdminLimits, useSaveAdminLimits } from '@/hooks/useAdmin';
import type { AdminLimits } from '@/requests/admin';
import { AccessLost } from '../../components/AccessLost';
import { LimitEditsForm, useLimitEdits } from '@/components/LimitEdits';
import { NumberField } from '@/components/NumberField';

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
  const id = useId();
  const edits = useLimitEdits(limits, useSaveAdminLimits());

  return (
    <LimitEditsForm edits={edits}>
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
              value={edits.valueOf(row)}
              onChange={(value) => edits.edit(row, value)}
            />
          </div>
        ))}
      </div>
      <p className="text-muted-foreground mx-0.5 mt-2 text-xs">
        {t('limitsHint', { count: customAccounts })}
      </p>
    </LimitEditsForm>
  );
}
