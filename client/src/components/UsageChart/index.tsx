'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { UsageDay, UsageHistory } from '@ai-chatbot/shared';
import { providerColor } from '@/components/ProviderDot';
import { formatCount } from '@/libs/formatCount';
import { formatTime } from '@/libs/formatTime';
import { cn } from '@/libs/utils';
import { ModelDot } from '@/components/ModelDot';

/** "2026-12-24" -> "24/12". From the text: a Date would shift the UTC day in some time zones. */
function shortDay(day: string): string {
  const [, month, date] = day.split('-');
  return `${date}/${month}`;
}

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);
const tokensOf = (day: UsageDay) => sum(day.models.map((m) => m.tokens));
const turnsOf = (day: UsageDay) => sum(day.models.map((m) => m.turns));
const tokensOfModel = (day: UsageDay, modelId: string) =>
  day.models.find((m) => m.modelId === modelId)?.tokens ?? 0;

/** Tokens per UTC day, stacked by model. One day is chosen and its numbers written out. */
export function UsageChart({
  history,
  emptyText,
}: {
  history: UsageHistory;
  /** In place of the sentence for the reader's own account. */
  emptyText?: string;
}) {
  const t = useTranslations('usage');
  // The day itself, not its position: the window moves when the date changes.
  const [chosen, setChosen] = useState<string | null>(null);
  const pressed = useRef(false);
  const { days, models } = history;
  const tokens = sum(days.map(tokensOf));
  const turns = sum(days.map(turnsOf));

  if (tokens === 0 && turns === 0) {
    return <p className="text-muted-foreground text-sm">{emptyText ?? t('empty')}</p>;
  }

  const last = days.length - 1;
  const found = days.findIndex((d) => d.day === chosen);
  const index = found === -1 ? last : found;
  const max = Math.max(1, ...days.map(tokensOf));
  const line = t('day', {
    day: shortDay(days[index].day),
    tokens: formatCount(tokensOf(days[index])),
    turns: formatCount(turnsOf(days[index])),
  });
  // By name: models of one provider share a colour.
  const used = models.flatMap((m) => {
    const own = days[index].models.find((u) => u.modelId === m.modelId);
    if (!own || (own.tokens === 0 && own.turns === 0)) return [];
    const text = t('dayModel', {
      model: m.label,
      tokens: formatCount(own.tokens),
      turns: formatCount(own.turns),
    });
    return [{ ...m, text }];
  });

  function move(e: KeyboardEvent) {
    const to = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: last,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setChosen(days[Math.min(last, Math.max(0, to))].day);
  }

  /** The day under the pointer, by its place across the plot; past an edge is the end day. */
  function chooseAt(e: PointerEvent<HTMLDivElement>) {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const at = Math.floor(((e.clientX - left) / width) * days.length);
    setChosen(days[Math.min(last, Math.max(0, at))].day);
  }

  function press(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    pressed.current = true;
    // So a mouse drag that leaves the plot still reaches it.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    chooseAt(e);
  }

  const release = () => {
    pressed.current = false;
  };

  return (
    // Relative, or the hidden table (absolute) escapes the page's scroller and makes the whole
    // document scroll.
    <div className="relative">
      <div className="border-border bg-surface rounded-md border p-4">
        <p className="text-base font-semibold">{t('total', { tokens: formatCount(tokens) })}</p>
        <p className="text-muted-foreground text-xs">
          {t('summary', {
            turns: formatCount(turns),
            average: formatCount(turns / days.length),
          })}
        </p>
        {/* Room for every model, so nothing jumps from one day to the next. */}
        <div
          data-testid="usage-day"
          className="mt-3 text-xs"
          style={{ height: `${models.length + 1}rem` }}
        >
          <p className="truncate font-medium">{line}</p>
          {used.map((m) => (
            <p key={m.modelId} className="flex items-center gap-1.5">
              <ModelDot provider={m.provider} />
              <span className="truncate">{m.text}</span>
            </p>
          ))}
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label={t('chartLabel')}
          aria-valuemin={1}
          aria-valuemax={days.length}
          aria-valuenow={index + 1}
          aria-valuetext={[line, ...used.map((m) => m.text)].join('. ')}
          onKeyDown={move}
          onPointerDown={press}
          onPointerMove={(e) => pressed.current && chooseAt(e)}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          className="border-border focus-visible:outline-ring mt-2 flex cursor-pointer touch-pan-y select-none h-[120px] gap-0.5 border-b focus-visible:outline-2 focus-visible:outline-offset-2 min-[700px]:h-[150px] min-[700px]:gap-1"
        >
          {days.map((d, i) => (
            <div
              key={d.day}
              data-day={d.day}
              className={cn(
                // Reversed, so the first model is the bottom of the stack.
                'flex h-full min-w-0 flex-1 flex-col-reverse gap-px',
                i === index && 'bg-primary-tint',
              )}
            >
              {models.map((m) => {
                const value = tokensOfModel(d, m.modelId);
                return value > 0 ? (
                  <div
                    key={m.modelId}
                    className={cn('min-h-0.5 rounded-t-[2px]', providerColor(m.provider))}
                    style={{ height: `${(value / max) * 100}%` }}
                  />
                ) : null;
              })}
            </div>
          ))}
        </div>
        <div
          aria-hidden="true"
          data-testid="usage-axis"
          className="text-muted-foreground mt-1.5 flex justify-between text-xs"
        >
          {[0, Math.floor(last / 2), last].map((i) => (
            <span key={i}>{shortDay(days[i].day)}</span>
          ))}
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
          {models.map((m) => (
            <li key={m.modelId} className="flex items-center gap-1.5">
              <ModelDot provider={m.provider} />
              {`${m.label} · ${formatCount(sum(days.map((d) => tokensOfModel(d, m.modelId))))}`}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-muted-foreground mx-0.5 mt-2 text-xs">
        {t('utcHint', { time: formatTime(`${days[last].day}T00:00:00Z`) })}
      </p>
      {/* The chart for screen readers: every number, not one day at a time. */}
      <div className="sr-only">
        <table>
          <caption>{t('tableCaption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('tableDay')}</th>
              {models.map((m) => (
                <th key={m.modelId} scope="col">
                  {m.label}
                </th>
              ))}
              <th scope="col">{t('tableTokens')}</th>
              <th scope="col">{t('tableTurns')}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day}>
                <th scope="row">{shortDay(d.day)}</th>
                {models.map((m) => (
                  <td key={m.modelId}>{formatCount(tokensOfModel(d, m.modelId))}</td>
                ))}
                <td>{formatCount(tokensOf(d))}</td>
                <td>{formatCount(turnsOf(d))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
