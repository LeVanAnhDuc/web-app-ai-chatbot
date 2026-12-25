import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { USER_PAGE_SIZES } from '@ai-chatbot/shared';
import { formatCount } from '@/libs/formatCount';
import { cn } from '@/libs/utils';

/** Up to this many pages are all named. */
const SLOTS = 7;

/** The pages to name, null for a gap: `1 … 4 5 6 … 12`. */
export function pageSlots(page: number, pages: number): (number | null)[] {
  const run = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (pages <= SLOTS) return run(1, pages);
  // Near an end the gap would hide a single page, so that page is named instead.
  if (page <= 4) return [...run(1, 5), null, pages];
  if (page >= pages - 3) return [1, null, ...run(pages - 4, pages)];
  return [1, null, ...run(page - 1, page + 1), null, pages];
}

const buttonClass =
  'hover:bg-accent focus-visible:outline-ring grid h-11 min-w-11 place-items-center rounded-md px-1 tabular-nums transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent';

/** Page size, which rows are shown, and the pages: always on one line. */
export function Pager({
  page,
  pages,
  size,
  range,
  onPage,
  onSize,
}: {
  page: number;
  /** null while unknown: only the current page is named, and the only way is back. */
  pages: number | null;
  size: number;
  /** Which rows are on screen; read out when it changes. */
  range: string;
  onPage(page: number): void;
  onSize(size: number): void;
}) {
  const t = useTranslations('admin');

  // aria-disabled, not disabled: the arrow that reaches the end must keep the focus.
  const arrow = (to: number, label: string, icon: ReactNode) => {
    const off = to < 1 || to > (pages ?? page);
    return (
      <button
        type="button"
        aria-label={label}
        aria-disabled={off || undefined}
        onClick={() => !off && onPage(to)}
        className={buttonClass}
      >
        {icon}
      </button>
    );
  };

  return (
    <div className="mt-2 flex shrink-0 items-center justify-between gap-2 text-sm whitespace-nowrap min-[700px]:gap-3">
      <label className="text-muted-foreground flex shrink-0 items-center gap-2">
        <span className="hidden min-[700px]:inline">{t('pageSize')}</span>
        <select
          aria-label={t('pageSizeLabel')}
          value={size}
          onChange={(e) => onSize(Number(e.target.value))}
          className="border-input bg-surface text-foreground focus-visible:outline-ring h-11 cursor-pointer rounded-md border px-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {USER_PAGE_SIZES.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
      <span role="status" className="text-muted-foreground min-w-0 truncate text-xs tabular-nums">
        {range}
      </span>
      <nav aria-label={t('pager')} className="flex shrink-0 items-center gap-0.5">
        {arrow(
          page - 1,
          t('pagePrevious'),
          <ChevronLeft aria-hidden="true" className="size-4" />,
        )}
        <span className="min-w-11 text-center tabular-nums min-[700px]:hidden">
          {pages === null
            ? formatCount(page)
            : t('pageOf', { page: formatCount(page), pages: formatCount(pages) })}
        </span>
        <ul className="hidden items-center gap-0.5 min-[700px]:flex">
          {(pages === null ? [page] : pageSlots(page, pages)).map((slot, i) =>
            slot === null ? (
              <li key={`gap-${i}`} aria-hidden="true" className="w-6 text-center">
                …
              </li>
            ) : (
              <li key={slot}>
                <button
                  type="button"
                  aria-label={t('pageNumber', { page: formatCount(slot) })}
                  aria-current={slot === page ? 'page' : undefined}
                  onClick={() => slot !== page && onPage(slot)}
                  className={cn(
                    buttonClass,
                    slot === page &&
                      'bg-primary-tint text-primary hover:bg-primary-tint font-semibold',
                  )}
                >
                  {formatCount(slot)}
                </button>
              </li>
            ),
          )}
        </ul>
        {arrow(page + 1, t('pageNext'), <ChevronRight aria-hidden="true" className="size-4" />)}
      </nav>
    </div>
  );
}
