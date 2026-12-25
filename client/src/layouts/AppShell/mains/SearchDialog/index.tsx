'use client';

import { Folder, MessageSquare, Search, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { cleanSearchQuery, SEARCH_QUERY_MAX, type SearchHit } from '@ai-chatbot/shared';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useConversations } from '@/hooks/useConversations';
import { opensElsewhere } from '@/libs/opensElsewhere';
import { dayLabel, hitHref, useDebounced, useSearch } from '@/hooks/useSearch';
import { cn } from '@/libs/utils';
import { Highlight } from '../../components/Highlight';

const DEBOUNCE_MS = 250;
const RECENT_COUNT = 8;

type GroupKind = 'recent' | SearchHit['kind'];

interface Row {
  id: string;
  group: GroupKind;
  href: string;
  title: ReactNode;
  snippet?: ReactNode;
  /** The project the conversation belongs to. */
  project?: string;
  /** At the end of the row: a date, or the text itself. */
  end: { at: string } | string;
}

interface SearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A result was opened (the phone drawer closes with it). */
  onNavigate?: (opened: { message: boolean }) => void;
  /** Gets the focus back when the dialog closes. */
  returnFocusRef: RefObject<HTMLElement | null>;
}

/** Finds a project by its name, a conversation by its name or by any message in it (FR-12). */
export function SearchDialog({
  open,
  onOpenChange,
  onNavigate,
  returnFocusRef,
}: SearchDialogProps) {
  const t = useTranslations('search');
  // The page moves focus to the message it opens; the closing dialog must not take it back.
  const openedMessage = useRef(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        onOpenAutoFocus={() => {
          openedMessage.current = false;
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (!openedMessage.current) returnFocusRef.current?.focus();
        }}
        onEscapeKeyDown={(e) => {
          // This Escape only cancels an IME composition.
          if (e.isComposing) e.preventDefault();
        }}
        className="inset-0 flex h-dvh w-full max-w-none translate-none flex-col overflow-hidden rounded-none p-0 min-[700px]:inset-auto min-[700px]:top-1/2 min-[700px]:left-1/2 min-[700px]:h-[560px] min-[700px]:max-h-[calc(100dvh-32px)] min-[700px]:w-[min(720px,calc(100%-64px))] min-[700px]:-translate-x-1/2 min-[700px]:-translate-y-1/2 min-[700px]:rounded-lg"
      >
        <DialogTitle className="sr-only">{t('title')}</DialogTitle>
        {/* Mounted with the dialog, so every opening starts from an empty query. */}
        <SearchPanel
          onOpened={(row) => {
            openedMessage.current = row.group === 'message';
            onOpenChange(false);
            onNavigate?.({ message: openedMessage.current });
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function SearchPanel({ onOpened }: { onOpened: (row: Row) => void }) {
  const t = useTranslations('search');
  const tApp = useTranslations('app');
  const uid = useId();
  const [text, setText] = useState('');
  const term = cleanSearchQuery(text) ?? '';
  // The raw text is what settles, so every key restarts the wait, a trailing space included.
  const settled = cleanSearchQuery(useDebounced(text, DEBOUNCE_MS)) ?? '';
  const search = useSearch(settled);
  const recent = useConversations();

  const searching = term !== '';
  const recentItems = recent.data?.pages[0]?.items;
  const pages = search.data?.pages;
  const rows = useMemo<Row[]>(() => {
    if (!searching) {
      return (recentItems ?? []).slice(0, RECENT_COUNT).map((item) => ({
        id: item.id,
        group: 'recent',
        href: `/c/${item.id}`,
        title: item.title,
        end: { at: item.lastMessageAt },
      }));
    }
    // Results of an earlier query are dropped the moment the words change.
    if (term !== settled) return [];
    // A conversation that moved between two page loads can come twice: the first one wins.
    const seen = new Set<string>();
    return (pages?.flatMap((p) => p.items) ?? [])
      .filter((hit) => !seen.has(hit.id) && seen.add(hit.id))
      .map((hit) => ({
        id: hit.id,
        group: hit.kind,
        href: hitHref(hit),
        end:
          hit.kind === 'project'
            ? t('conversationCount', { count: hit.conversationCount })
            : { at: hit.lastMessageAt },
        project: hit.kind === 'project' ? undefined : hit.project?.name,
        ...(hit.kind === 'message'
          ? {
              title: hit.title,
              snippet: (
                <>
                  <span className="text-foreground font-medium">
                    {hit.role === 'user' ? t('byUser') : t('byAssistant')}
                  </span>{' '}
                  <Highlight text={hit.snippet} matches={hit.matches} />
                </>
              ),
            }
          : {
              title: (
                <Highlight
                  text={hit.kind === 'project' ? hit.name : hit.title}
                  matches={hit.matches}
                />
              ),
            }),
      }));
  }, [searching, recentItems, term, settled, pages, t]);

  // The choice belongs to one query; under another query it falls back to the first row.
  const [choice, setChoice] = useState({ term: '', id: '' });
  const chosen = choice.term === term ? rows.findIndex((r) => r.id === choice.id) : -1;
  const activeIndex = Math.max(chosen, 0);
  const optionId = (index: number) => `${uid}-option-${index}`;
  const activeId = rows.length > 0 ? optionId(activeIndex) : undefined;

  function move(step: 1 | -1) {
    const next = Math.min(Math.max(activeIndex + step, 0), rows.length - 1);
    const row = rows[next];
    if (!row) return;
    setChoice({ term, id: row.id });
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // An Enter that confirms an IME candidate must not open a result (see Composer).
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter' && activeId) {
      e.preventDefault();
      // The row is a link: activating it keeps one way of opening a result.
      document.getElementById(activeId)?.click();
    }
  }

  const waiting = searching ? term !== settled || search.isPending : recent.isPending;
  const failed = searching ? search.isError && !search.data : recent.isError && !recent.data;

  let body: ReactNode;
  if (waiting) body = <Loading label={searching ? t('loading') : tApp('historyLoading')} />;
  else if (failed) {
    body = (
      <Failed
        message={searching ? t('failed') : tApp('historyLoadFailed')}
        onRetry={() => void (searching ? search.refetch() : recent.refetch())}
      />
    );
  } else if (rows.length === 0) {
    body = (
      <p role="status" className="text-muted-foreground px-3 py-3 text-sm break-words">
        {searching ? t('empty', { query: term }) : tApp('emptyHistory')}
      </p>
    );
  } else {
    body = (
      <Results
        id={`${uid}-list`}
        rows={rows}
        activeIndex={activeIndex}
        optionId={optionId}
        onOpen={onOpened}
      />
    );
  }

  return (
    <>
      <div className="flex min-h-15 shrink-0 items-center gap-3 border-b py-1.5 pr-2 pl-4.5 transition-colors duration-150 has-[input:focus-visible]:border-primary">
        <Search aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
        <input
          type="text"
          role="combobox"
          aria-label={t('label')}
          aria-expanded={rows.length > 0}
          aria-controls={rows.length > 0 ? `${uid}-list` : undefined}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={SEARCH_QUERY_MAX}
          placeholder={t('placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          className="placeholder:text-muted-foreground h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
        />
        <DialogClose
          aria-label={t('close')}
          className="hover:bg-ghost-hover focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-md transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <X aria-hidden="true" className="size-5" />
        </DialogClose>
      </div>
      {/* Keyed by the words: a new query starts at the top of the list. */}
      <div key={term} className="scrollbar-edge min-h-0 flex-1 overflow-y-auto py-2 pr-0.5 pl-2">
        {body}
        {searching && rows.length > 0 ? (
          <MoreResults
            enabled={search.hasNextPage && !search.isFetchingNextPage}
            loading={search.isFetchingNextPage}
            failed={search.isFetchNextPageError}
            onLoad={() => void search.fetchNextPage()}
          />
        ) : null}
      </div>
      <div className="text-muted-foreground hidden shrink-0 gap-4.5 border-t px-5 py-2.5 text-xs min-[700px]:flex">
        {(['hintMove', 'hintOpen', 'hintClose'] as const).map((key) => (
          <span key={key}>
            {t.rich(key, {
              key: (chunks) => <b className="text-foreground font-semibold">{chunks}</b>,
            })}
          </span>
        ))}
      </div>
    </>
  );
}

function Results({
  id,
  rows,
  activeIndex,
  optionId,
  onOpen,
}: {
  id: string;
  rows: Row[];
  activeIndex: number;
  optionId: (index: number) => string;
  onOpen: (row: Row) => void;
}) {
  const t = useTranslations('search');
  const tApp = useTranslations('app');
  const locale = useLocale();
  const [now] = useState(() => new Date());
  const headings: Record<GroupKind, string> = {
    recent: t('recent'),
    project: t('projects'),
    title: t('titles'),
    message: t('messages'),
  };
  const words = { today: tApp('groupToday'), yesterday: t('yesterday') };

  // Rows arrive ordered by group.
  const groups: { kind: GroupKind; rows: { row: Row; index: number }[] }[] = [];
  rows.forEach((row, index) => {
    const last = groups.at(-1);
    if (last?.kind === row.group) last.rows.push({ row, index });
    else groups.push({ kind: row.group, rows: [{ row, index }] });
  });

  function open(e: MouseEvent, row: Row) {
    // Opened in another tab or window: the search stays.
    if (opensElsewhere(e)) return;
    onOpen(row);
  }

  return (
    <div role="listbox" id={id} aria-label={t('results')}>
      {groups.map(({ kind, rows: items }) => (
        <div key={kind} role="group" aria-labelledby={`${id}-${kind}`}>
          <div
            id={`${id}-${kind}`}
            role="presentation"
            className="text-muted-foreground px-3 pt-3 pb-1 text-xs font-medium"
          >
            {headings[kind]}
          </div>
          {items.map(({ row, index }) => {
            const Icon = kind === 'project' ? Folder : MessageSquare;
            return (
              <Link
                key={row.id}
                id={optionId(index)}
                role="option"
                aria-selected={index === activeIndex}
                tabIndex={-1}
                href={row.href}
                // Typing would otherwise prefetch every conversation that comes and goes.
                prefetch={false}
                onClick={(e) => open(e, row)}
                className={cn(
                  'hover:bg-ghost-hover flex min-h-11 items-start gap-3 rounded-sm px-3 text-sm transition-colors duration-150',
                  row.snippet ? 'py-2.5' : 'py-3',
                  index === activeIndex && 'bg-primary-tint hover:bg-primary-tint',
                )}
              >
                <Icon aria-hidden="true" className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 truncate font-medium">{row.title}</span>
                    {row.project ? ' ' : null}
                    {row.project ? (
                      // The title gives way first; the name never takes more than its share.
                      <span className="text-muted-foreground max-w-[40%] shrink-0 truncate text-xs">
                        <span className="sr-only">{t('inProject')}</span> {row.project}
                      </span>
                    ) : null}
                  </span>
                  {row.snippet ? (
                    <span className="text-muted-foreground mt-0.5 line-clamp-2 break-words">
                      {row.snippet}
                    </span>
                  ) : null}
                </span>
                <span className="text-muted-foreground shrink-0 text-xs leading-5">
                  {typeof row.end === 'string' ? row.end : dayLabel(row.end.at, now, locale, words)}
                </span>
              </Link>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Loads the next page when the end of the list scrolls into view. */
function MoreResults({
  enabled,
  loading,
  failed,
  onLoad,
}: {
  enabled: boolean;
  loading: boolean;
  failed: boolean;
  onLoad: () => void;
}) {
  const t = useTranslations('search');
  const sentinel = useRef<HTMLDivElement>(null);
  const load = useRef(onLoad);
  useEffect(() => {
    load.current = onLoad;
  });
  const watch = enabled && !failed;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !watch) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) load.current();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [watch]);
  return (
    <>
      {loading ? <Loading label={t('loading')} /> : null}
      {failed && !loading ? <Failed message={t('moreFailed')} onRetry={onLoad} /> : null}
      <div ref={sentinel} aria-hidden="true" className="h-px" />
    </>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex h-11 items-center gap-3 px-3 motion-safe:animate-pulse">
          <div className="bg-muted size-4 rounded-sm" />
          <div className="bg-muted h-3 w-1/2 rounded-sm" />
        </div>
      ))}
    </div>
  );
}

function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useTranslations('search');
  return (
    <div role="alert" className="flex flex-col items-start gap-1 px-3 py-3">
      <p className="text-muted-foreground text-sm">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="text-primary hover:bg-ghost-hover focus-visible:outline-ring -mx-2 inline-flex h-11 items-center rounded-sm px-2 text-sm font-medium focus-visible:outline-2"
      >
        {t('retry')}
      </button>
    </div>
  );
}
