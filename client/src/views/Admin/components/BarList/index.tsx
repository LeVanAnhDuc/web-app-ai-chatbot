import { useId, type ReactNode } from 'react';
import { cn } from '@/libs/utils';

export interface BarRow {
  key: string;
  name: ReactNode;
  value: number;
  /** The number in words, and what else belongs to it. */
  text: string;
  note?: string;
  /** Background class of the bar. */
  color?: string;
}

/** Magnitudes side by side: a name, its number, and a bar against the largest one. */
export function BarList({ title, rows, empty }: { title: string; rows: BarRow[]; empty: string }) {
  const headingId = useId();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section
      aria-labelledby={headingId}
      className="border-border bg-surface min-w-0 rounded-md border p-4"
    >
      <h2 id={headingId} className="mb-3 text-sm font-semibold">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <li key={row.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{row.name}</span>
                <span className="shrink-0 text-xs tabular-nums">
                  <span className="font-medium">{row.text}</span>
                  {row.note && <span className="text-muted-foreground"> · {row.note}</span>}
                </span>
              </div>
              <div aria-hidden="true" className="bg-border mt-1.5 h-1.5 rounded-full">
                <div
                  className={cn('h-full min-w-0.5 rounded-full', row.color ?? 'bg-primary')}
                  style={{ width: `${(row.value / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
