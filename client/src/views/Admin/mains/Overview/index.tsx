'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { AdminStats } from '@ai-chatbot/shared';
import { LoadState } from '@/components/LoadState';
import { modelColors } from '@/components/ProviderDot';
import { UsageChart } from '@/components/UsageChart';
import { isAccessLost, useAdminStats } from '@/hooks/useAdmin';
import { formatCount } from '@/libs/formatCount';
import { formatSize } from '@/libs/formatSize';
import { shortDay } from '@/libs/formatTime';
import { AccessLost } from '../../components/AccessLost';
import { BarList } from '../../components/BarList';
import { DayBars } from '../../components/DayBars';

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** The whole app in 30 days. Numbers only: an admin never sees what was written. */
export function Overview() {
  const t = useTranslations('admin');
  const query = useAdminStats();
  if (isAccessLost(query.error)) return <AccessLost />;
  if (!query.data) {
    return (
      <LoadState
        failed={query.isError && !query.isFetching}
        message={t('statsLoadFailed')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <Stats stats={query.data} />;
}

function Stats({ stats }: { stats: AdminStats }) {
  const t = useTranslations('admin');
  const tUsage = useTranslations('usage');
  const { history, activeUsers, users, files, topUsers } = stats;
  const today = history.days.at(-1)!;
  const turnsText = (turns: number) => t('turns', { count: formatCount(turns) });

  const colorOf = modelColors(history.models);
  const byModel = history.models
    .map((model) => {
      const own = history.days.flatMap((d) => d.models.filter((m) => m.modelId === model.modelId));
      return {
        ...model,
        tokens: sum(own.map((m) => m.tokens)),
        turns: sum(own.map((m) => m.turns)),
      };
    })
    .toSorted((a, b) => b.tokens - a.tokens);

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 min-[1100px]:grid-cols-4">
        <Tile
          name={t('turnsToday')}
          value={formatCount(sum(today.models.map((m) => m.turns)))}
          note={t('turnsMonth', {
            count: formatCount(sum(history.days.flatMap((d) => d.models.map((m) => m.turns)))),
          })}
        />
        <Tile
          name={t('tokensTodayAll')}
          value={formatCount(sum(today.models.map((m) => m.tokens)))}
          note={t('tokensMonth', { count: formatCount(sum(byModel.map((m) => m.tokens))) })}
        />
        <Tile
          name={t('activeToday')}
          value={formatCount(activeUsers.at(-1)!)}
          note={t('accounts', {
            total: formatCount(users.total),
            joined: formatCount(users.joined),
          })}
        />
        <Tile
          name={t('filesKept')}
          value={formatSize(files.bytes)}
          note={t('fileCount', { count: formatCount(files.count) })}
        />
      </dl>
      <div className="grid gap-4 min-[1100px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section>
          <h2 className="sr-only">{tUsage('history')}</h2>
          <UsageChart history={history} emptyText={t('noUsageYet')} />
        </section>
        <BarList
          title={t('byModel')}
          empty={t('noUsageYet')}
          rows={byModel.map((m) => ({
            key: m.modelId,
            name: m.label,
            value: m.tokens,
            text: formatCount(m.tokens),
            note: turnsText(m.turns),
            color: colorOf(m.modelId),
          }))}
        />
        <DayBars
          title={t('activeByDay')}
          days={history.days.map((d) => shortDay(d.day))}
          values={activeUsers}
          say={(day, count) => t('activeOn', { day, count })}
          columns={[tUsage('tableDay'), t('activeUsers')]}
        />
        <BarList
          title={t('topUsers')}
          empty={t('noUsageYet')}
          rows={topUsers.map((u) => ({
            key: u.id,
            name: (
              <Link
                href={`/admin/users/${u.id}`}
                className="focus-visible:outline-ring rounded-sm hover:underline focus-visible:outline-2"
              >
                {u.email}
              </Link>
            ),
            value: u.tokens,
            text: formatCount(u.tokens),
            note: turnsText(u.turns),
          }))}
        />
      </div>
    </div>
  );
}

function Tile({ name, value, note }: { name: string; value: string; note: string }) {
  return (
    <div className="border-border bg-surface min-w-0 rounded-md border p-4">
      <dt className="text-muted-foreground text-xs">{name}</dt>
      <dd className="mt-1 truncate text-xl font-semibold">{value}</dd>
      <dd className="text-muted-foreground mt-0.5 text-xs">{note}</dd>
    </div>
  );
}
