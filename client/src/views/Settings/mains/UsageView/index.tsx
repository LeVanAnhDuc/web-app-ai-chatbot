'use client';

import { useTranslations } from 'next-intl';
import { LoadState } from '@/components/LoadState';
import { formatTime } from '@/libs/formatTime';
import { useUsageHistory, useUsageToday } from '@/hooks/useUsage';
import { UsageBars } from '@/components/UsageBars';
import { UsageChart } from '@/components/UsageChart';

/** The account's own usage: today, then the last 30 days. */
export function UsageView() {
  const t = useTranslations('usage');
  const today = useUsageToday();
  const history = useUsageHistory();
  return (
    <div className="grid items-start gap-x-6 gap-y-7 min-[1100px]:grid-cols-2">
      <section>
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold">{t('today')}</h2>
          {today.data && (
            <span className="text-muted-foreground text-xs">
              {t('resets', { time: formatTime(today.data.resetsAt) })}
            </span>
          )}
        </div>
        {today.data ? (
          <UsageBars today={today.data} />
        ) : (
          <LoadState
            failed={today.isError && !today.isFetching}
            message={t('loadTodayFailed')}
            onRetry={() => void today.refetch()}
          />
        )}
      </section>
      <section>
        <h2 className="mb-2.5 text-sm font-semibold">{t('history')}</h2>
        {history.data ? (
          <UsageChart history={history.data} />
        ) : (
          <LoadState
            failed={history.isError && !history.isFetching}
            message={t('loadHistoryFailed')}
            onRetry={() => void history.refetch()}
          />
        )}
      </section>
    </div>
  );
}
