'use client';

import { ChevronRight, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from 'react';
import { EMAIL_MAX, USER_PAGE_SIZES, type AdminUserRow } from '@ai-chatbot/shared';
import { LoadState } from '@/components/LoadState';
import { Input } from '@/components/ui/input';
import { isAccessLost, useAdminUsers } from '@/hooks/useAdmin';
import type { UsersQuery } from '@/requests/admin';
import { opensElsewhere } from '@/libs/opensElsewhere';
import { pushUrl, replaceUrl } from '@/hooks/useLeaveGuard';
import { cn } from '@/libs/utils';
import { AccessLost } from '../../components/AccessLost';
import { Pager } from '../../components/Pager';
import { Tag } from '@/components/Tag';
import { useFormats } from '@/hooks/useFormats';

const DEBOUNCE_MS = 300;
const DEFAULT_SIZE = USER_PAGE_SIZES[0];

/** What the URL asks for; anything it cannot mean is the default. */
function readQuery(params: URLSearchParams): UsersQuery {
  const page = params.get('page') ?? '';
  const size = Number(params.get('size'));
  return {
    q: params.get('q') ?? '',
    page: /^[1-9]\d{0,6}$/.test(page) ? Number(page) : 1,
    size: USER_PAGE_SIZES.find((option) => option === size) ?? DEFAULT_SIZE,
  };
}

function usersUrl({ q, page, size }: UsersQuery): string {
  const params = new URLSearchParams({ tab: 'users' });
  if (q.trim()) params.set('q', q);
  if (page > 1) params.set('page', String(page));
  if (size !== DEFAULT_SIZE) params.set('size', String(size));
  return `/admin?${params.toString()}`;
}

/**
 * The text of the search box: it shows at once, and `write` puts it in the URL when typing
 * stops. Any other change of the URL (the back button) replaces it.
 */
function useSearchText(q: string, write: (q: string) => void) {
  // `from` is the URL's text while typing, `sent` what was last written over it: the URL
  // follows a write a moment later, and keys pressed in between must survive that.
  const [typed, setTyped] = useState<{ text: string; from: string; sent?: string } | null>(null);
  if (typed && typed.from !== q) {
    setTyped(typed.sent === q && typed.text !== q ? { text: typed.text, from: q } : null);
  }

  const settle = useEffectEvent((text: string) => {
    if (text === q) return;
    setTyped((now) => now && { ...now, sent: text });
    write(text);
  });
  const text = typed?.text;
  useEffect(() => {
    if (text === undefined) return;
    const timer = setTimeout(() => settle(text), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  return {
    text: text ?? q,
    type: (next: string) => setTyped((now) => ({ text: next, from: q, sent: now?.sent })),
    forget: () => setTyped(null),
  };
}

/** Every account, by email. The URL holds the search, the page and its size. */
export function UsersTable() {
  const t = useTranslations('admin');
  const { formatCount } = useFormats();
  const asked = readQuery(useSearchParams());
  const { q, page, size } = asked;
  const query = useAdminUsers(asked);
  const search = useSearchText(q, (next) => replaceUrl(usersUrl({ q: next, page: 1, size })));
  const { data, isPlaceholderData } = query;
  // Outlives a page that fails to load, so the pager can still lead away from it.
  const [counted, setCounted] = useState<{ q: string; total: number } | null>(null);
  if (data && (data.q !== counted?.q || data.total !== counted.total)) {
    setCounted({ q: data.q, total: data.total });
  }
  // Another search's total says nothing about this one: null until its own has arrived.
  const pages = counted?.q === q.trim() ? Math.max(1, Math.ceil(counted.total / size)) : null;

  const lastPage = data && !isPlaceholderData && pages !== null && page > pages ? pages : null;
  useEffect(() => {
    if (lastPage !== null) replaceUrl(usersUrl({ q, page: lastPage, size }));
  }, [q, lastPage, size]);

  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [q, page, size]);

  if (isAccessLost(query.error)) return <AccessLost />;

  /** Of the rows on screen, which while a page loads are still those before it. */
  function range(): string {
    if (data?.total === 0) return t('usersRangeNone');
    if (!data || data.items.length === 0) return '';
    const from = (data.page - 1) * data.size + 1;
    return t('usersRange', {
      from: formatCount(from),
      to: formatCount(from + data.items.length - 1),
      total: formatCount(data.total),
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative shrink-0">
        <Search
          aria-hidden="true"
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <Input
          type="search"
          aria-label={t('searchUsers')}
          placeholder={t('searchUsers')}
          maxLength={EMAIL_MAX}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={search.text}
          onChange={(e) => search.type(e.target.value)}
          className="pl-9"
        />
      </div>
      <div
        ref={body}
        // The header covers the top: a row scrolled to by the focus stops below it.
        className="scrollbar-edge border-border bg-surface mt-3 min-h-24 flex-1 scroll-pt-12 overflow-y-auto rounded-md border"
      >
        {data === undefined ? (
          <div className="px-4">
            <LoadState
              failed={query.isError && !query.isFetching}
              message={t('usersLoadFailed')}
              onRetry={() => void query.refetch()}
            />
          </div>
        ) : data.total === 0 ? (
          <p
            aria-busy={isPlaceholderData}
            className={cn(
              'text-muted-foreground p-4 text-sm break-words transition-opacity duration-150',
              isPlaceholderData && 'opacity-60',
            )}
          >
            {t('noUsersFound', { q: data.q })}
          </p>
        ) : (
          <Table
            rows={data.items}
            busy={isPlaceholderData}
            // A search still waiting must not write its URL over the page being opened.
            onNavigate={search.forget}
          />
        )}
      </div>
      <Pager
        page={pages === null ? page : Math.min(page, pages)}
        pages={pages}
        size={size}
        range={range()}
        onPage={(next) => pushUrl(usersUrl({ q, page: next, size }))}
        onSize={(next) => pushUrl(usersUrl({ q, page: 1, size: next }))}
      />
    </div>
  );
}

const headClass =
  'bg-surface text-muted-foreground border-border sticky top-0 z-1 border-b py-2.5 pl-3 text-xs font-medium min-[700px]:px-4';
const cellClass = 'h-[52px] truncate pl-3 min-[700px]:px-4';

function Table({
  rows,
  busy,
  onNavigate,
}: {
  rows: AdminUserRow[];
  busy: boolean;
  onNavigate(): void;
}) {
  const t = useTranslations('admin');
  const { formatCount } = useFormats();

  /** The whole row opens the account, through its one link. */
  function openRow(e: MouseEvent<HTMLTableRowElement>) {
    if (opensElsewhere(e) || (e.target as Element).closest('a')) return;
    e.currentTarget.querySelector('a')?.click();
  }

  return (
    <table
      aria-label={t('tabUsers')}
      aria-busy={busy}
      className={cn(
        'w-full table-fixed border-separate border-spacing-0 text-left text-sm transition-opacity duration-150',
        busy && 'opacity-60',
      )}
    >
      <thead>
        <tr>
          <th scope="col" className={headClass}>
            {t('columnEmail')}
          </th>
          <th scope="col" className={cn(headClass, 'w-[92px] min-[700px]:w-[130px]')}>
            {t('columnRole')}
          </th>
          <th
            scope="col"
            className={cn(headClass, 'w-[92px] pr-3 text-right min-[700px]:w-[150px]')}
          >
            {t('columnToday')}
          </th>
          <td aria-hidden="true" className={cn(headClass, 'hidden w-12 min-[700px]:table-cell')} />
        </tr>
      </thead>
      <tbody className="[&>tr:not(:last-child)>td]:border-border [&>tr:not(:last-child)>td]:border-b">
        {rows.map((user) => (
          <tr
            key={user.id}
            onClick={openRow}
            className="hover:bg-background cursor-pointer transition-colors duration-150"
          >
            <td className="h-[52px] p-0">
              <Link
                href={`/admin/users/${encodeURIComponent(user.id)}`}
                prefetch={false}
                onNavigate={onNavigate}
                className="focus-visible:outline-ring block truncate py-4 pl-3 font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 min-[700px]:px-4"
              >
                {user.email}
              </Link>
            </td>
            <td className={cellClass}>
              {user.role === 'admin' ? (
                <Tag strong>{t('roleAdmin')}</Tag>
              ) : (
                <span className="text-muted-foreground text-xs">{t('roleUser')}</span>
              )}
            </td>
            <td className={cn(cellClass, 'pr-3 text-right tabular-nums')}>
              {formatCount(user.tokensToday)}
            </td>
            <td
              aria-hidden="true"
              className="text-muted-foreground hidden pr-4 min-[700px]:table-cell"
            >
              <ChevronRight className="ml-auto size-4" />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
