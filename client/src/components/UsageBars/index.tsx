'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { ModelUsage, UsageToday } from '@ai-chatbot/shared';
import { leftOf } from '@/hooks/useUsage';
import { cn } from '@/libs/utils';
import { ModelDot } from '@/components/ModelDot';
import { useFormats } from '@/hooks/useFormats';

/** Today's tokens of each model against its limit. */
export function UsageBars({
  today,
  noteOf,
}: {
  today: UsageToday;
  /** Something to say after a model's name. */
  noteOf?: (modelId: string) => ReactNode;
}) {
  const t = useTranslations('usage');
  if (today.models.length === 0) {
    return <p className="text-muted-foreground text-sm">{t('noModels')}</p>;
  }
  return (
    <ul className="border-border bg-surface divide-border divide-y rounded-md border">
      {today.models.map((m) => (
        <Row key={m.modelId} model={m} note={noteOf?.(m.modelId)} />
      ))}
    </ul>
  );
}

function Row({ model, note }: { model: ModelUsage; note?: ReactNode }) {
  const t = useTranslations('usage');
  const { formatCount } = useFormats();
  const { label, provider, used, limit, turns } = model;
  const left = leftOf(model);
  const usedUp = left === 0;
  const values = {
    used: formatCount(used),
    turns: formatCount(turns),
    b: (chunks: ReactNode) => <b className="text-foreground font-medium">{chunks}</b>,
  };
  return (
    <li className="px-4 py-3.5">
      <p className="flex items-center gap-2 text-sm font-medium">
        <ModelDot provider={provider} />
        {label}
        {note}
      </p>
      {limit !== null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          aria-valuetext={`${formatCount(used)} / ${formatCount(limit)}`}
          className="bg-border mt-2.5 h-1 overflow-hidden rounded-full"
        >
          <div
            className={cn('h-full rounded-full', usedUp ? 'bg-destructive' : 'bg-primary')}
            style={{ width: `${usedUp ? 100 : (used / limit) * 100}%` }}
          />
        </div>
      )}
      <p className="text-muted-foreground mt-2 flex flex-wrap justify-between gap-x-3 text-xs">
        <span>
          {limit === null
            ? t.rich('used', values)
            : t.rich('usedOfLimit', { ...values, limit: formatCount(limit) })}
        </span>
        <span className={cn(usedUp && 'text-destructive font-medium')}>
          {left === null
            ? t('unlimited')
            : usedUp
              ? t('usedUp')
              : t('left', { left: formatCount(left) })}
        </span>
      </p>
    </li>
  );
}
