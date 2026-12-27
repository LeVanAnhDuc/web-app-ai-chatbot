'use client';

import { useId, useState } from 'react';
import { cn } from '@/libs/utils';

/**
 * One number a day as columns. The line above names the day under the pointer, else the last
 * one; a hidden table has them all.
 */
export function DayBars({
  title,
  days,
  values,
  say,
  columns,
}: {
  title: string;
  /** As shown, "24/12". */
  days: string[];
  values: number[];
  say(day: string, value: number): string;
  /** Headings of the hidden table. */
  columns: [string, string];
}) {
  const headingId = useId();
  const last = days.length - 1;
  const [hovered, setHovered] = useState<number | null>(null);
  const shown = hovered ?? last;
  const max = Math.max(1, ...values);
  return (
    <section
      aria-labelledby={headingId}
      className="border-border bg-surface relative flex min-w-0 flex-col rounded-md border p-4"
    >
      <h2 id={headingId} className="text-sm font-semibold">
        {title}
      </h2>
      <p className="text-muted-foreground mt-1 text-xs">{say(days[shown]!, values[shown]!)}</p>
      <div
        aria-hidden="true"
        onPointerLeave={() => setHovered(null)}
        className="border-border mt-4 flex min-h-[120px] flex-1 items-end border-b"
      >
        {values.map((value, i) => (
          <div
            key={days[i]}
            onPointerEnter={() => setHovered(i)}
            className={cn(
              'flex h-full min-w-0 flex-1 items-end px-px min-[700px]:px-0.5',
              i === shown && 'bg-primary-tint',
            )}
          >
            <div
              className={cn('bg-primary w-full rounded-t-[4px]', value > 0 && 'min-h-0.5')}
              style={{ height: `${(value / max) * 100}%` }}
            />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="text-muted-foreground mt-1.5 flex justify-between text-xs">
        {[0, Math.floor(last / 2), last].map((i) => (
          <span key={i}>{days[i]}</span>
        ))}
      </div>
      {/* The class on a wrapper: a table does not shrink to 1px, it would make the page scroll. */}
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              {columns.map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day, i) => (
              <tr key={day}>
                <th scope="row">{day}</th>
                <td>{values[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
