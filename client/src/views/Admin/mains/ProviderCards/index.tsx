'use client';

import { RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import type { ProviderQuota, QuotaMetric } from '@ai-chatbot/shared';
import { ProviderDot } from '@/components/ProviderDot';
import { LoadState } from '@/components/LoadState';
import { Button } from '@/components/ui/button';
import { useFormats } from '@/hooks/useFormats';
import { isAccessLost, useProviderQuotas } from '@/hooks/useAdmin';
import { formatTime } from '@/libs/formatTime';
import { cn } from '@/libs/utils';
import { AccessLost } from '../../components/AccessLost';
import { ProviderLimitDialog, type LimitTarget } from '../../components/ProviderLimitDialog';

/**
 * The dialog saves both day limits of a model, so it is only offered when both are known:
 * saving with one missing would clear it.
 */
function canEdit(metrics: QuotaMetric[], { editable, window, modelId }: QuotaMetric): boolean {
  if (!editable || window !== 'day' || !modelId) return false;
  const day = metrics.filter((m) => m.modelId === modelId && m.window === 'day');
  return (['requests', 'tokens'] as const).every((kind) => day.some((m) => m.kind === kind));
}

/** The key's limits of one model as they are now: the dialog edits both at once. */
function limitTarget(metrics: QuotaMetric[], modelId: string): LimitTarget {
  const own = metrics.filter((m) => m.modelId === modelId && m.window === 'day');
  const limitOf = (kind: QuotaMetric['kind']) => own.find((m) => m.kind === kind)?.limit ?? null;
  return {
    modelId,
    label: own[0]?.modelLabel ?? modelId,
    requestsPerDay: limitOf('requests'),
    tokensPerDay: limitOf('tokens'),
  };
}

export function ProviderCards() {
  const t = useTranslations('admin');
  const query = useProviderQuotas();
  const [target, setTarget] = useState<LimitTarget | null>(null);
  const [open, setOpen] = useState(false);
  // The dialog has many openers, so the one used takes the focus back.
  const opener = useRef<HTMLElement | null>(null);

  if (isAccessLost(query.error)) return <AccessLost />;
  const providers = query.data;
  if (providers === undefined) {
    return (
      <LoadState
        failed={query.isError && !query.isFetching}
        message={t('providersLoadFailed')}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const counted = providers.some((p) => p.metrics.some((m) => m.source === 'counted'));
  return (
    <>
      {providers.length === 0 ? (
        <p className="text-muted-foreground py-2 text-sm">{t('noProviders')}</p>
      ) : (
        <div className="grid items-start gap-3 min-[700px]:grid-cols-2 min-[1300px]:grid-cols-3">
          {providers.map((p) => (
            <Card
              key={p.provider}
              quota={p}
              onEdit={(modelId, button) => {
                opener.current = button;
                setTarget(limitTarget(p.metrics, modelId));
                setOpen(true);
              }}
            />
          ))}
        </div>
      )}
      {query.isError && !query.isFetching && (
        <p role="alert" className="text-destructive mt-3 text-sm">
          {t('refreshFailed')}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-xs">{counted && t('countedNote')}</p>
        <Button
          type="button"
          variant="ghost"
          className="ml-auto"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw aria-hidden="true" />
          {t('refresh')}
        </Button>
      </div>
      <ProviderLimitDialog
        open={open}
        target={target}
        onOpenChange={setOpen}
        returnFocus={() => opener.current?.focus()}
      />
    </>
  );
}

function Card({
  quota,
  onEdit,
}: {
  quota: ProviderQuota;
  onEdit(modelId: string, button: HTMLElement): void;
}) {
  const t = useTranslations('admin');
  const tProviders = useTranslations('providers');
  const headingId = useId();
  const manyModels = new Set(quota.metrics.flatMap((m) => m.modelId ?? [])).size > 1;

  return (
    <section aria-labelledby={headingId} className="border-border bg-surface rounded-md border p-4">
      <h2 id={headingId} className="mb-3 flex items-center gap-2 text-base font-semibold">
        <ProviderDot provider={quota.provider} className="size-2.5" />
        {tProviders.has(quota.provider) ? tProviders(quota.provider) : quota.provider}
      </h2>
      {quota.status === 'unavailable' ? (
        <p className="text-muted-foreground text-sm">{t('unavailable')}</p>
      ) : quota.metrics.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('noMetrics')}</p>
      ) : (
        <ul className="divide-border divide-y">
          {quota.metrics.map((m) => {
            const name = t(`metric.${m.kind}.${m.window}`);
            const model = manyModels && (m.modelLabel ?? m.modelId);
            return (
              <Metric
                key={`${m.modelId}-${m.kind}-${m.window}`}
                metric={m}
                canEdit={canEdit(quota.metrics, m)}
                name={model ? `${name} · ${model}` : name}
                onEdit={onEdit}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Metric({
  metric: { used, limit, source, observedAt, resetsAt, editable, modelId },
  canEdit,
  name,
  onEdit,
}: {
  metric: QuotaMetric;
  canEdit: boolean;
  name: string;
  onEdit(modelId: string, button: HTMLElement): void;
}) {
  const t = useTranslations('admin');
  const { formatCount } = useFormats();
  const tUsage = useTranslations('usage');
  // A limit of 0 is full; without a limit there is nothing to fill.
  const share = limit === null ? 0 : limit === 0 ? 1 : Math.min(1, used / limit);
  const origin = [
    t(source === 'provider' ? 'sourceProvider' : 'sourceCounted'),
    source === 'counted' && editable && limit !== null && t('handLimit'),
    formatTime(observedAt),
  ].filter(Boolean);
  const action = t(limit === null ? 'setLimit' : 'editLimit');

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <p className="text-sm font-medium">{name}</p>
      <div aria-hidden="true" className="bg-border mt-2.5 mb-2 h-1 overflow-hidden rounded-full">
        <div
          className={cn('h-full rounded-full', share === 1 ? 'bg-destructive' : 'bg-primary')}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <div className="text-muted-foreground mb-1.5 flex justify-between gap-3 text-xs">
        <span>
          <span className="text-foreground font-medium">{formatCount(used)}</span>
          {limit !== null && ` / ${formatCount(limit)}`}
        </span>
        <span>
          {limit === null
            ? editable
              ? t('noKeyLimit')
              : tUsage('unlimited')
            : t('remaining', { count: formatCount(Math.max(0, limit - used)) })}
        </span>
      </div>
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 text-xs">
        <span>{origin.join(' · ')}</span>
        {resetsAt && <span>{t('resetsAt', { time: formatTime(resetsAt) })}</span>}
        {canEdit && modelId && (
          <button
            type="button"
            aria-label={t('limitButton', { action, metric: name })}
            onClick={(e) => onEdit(modelId, e.currentTarget)}
            className="text-primary focus-visible:outline-ring -mx-2 min-h-11 cursor-pointer rounded-sm px-2 font-medium hover:underline focus-visible:outline-2"
          >
            {action}
          </button>
        )}
      </div>
    </li>
  );
}
