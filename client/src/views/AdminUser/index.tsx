'use client';

import { Shield } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useContext, useId } from 'react';
import { createPortal } from 'react-dom';
import type { AdminUserDetail } from '@ai-chatbot/shared';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';
import { ProviderDot } from '@/components/ProviderDot';
import { useDialog } from '@/hooks/useDialog';
import { LoadState } from '@/components/LoadState';
import { Button, buttonVariants } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { UsageBars } from '@/components/UsageBars';
import { UsageChart } from '@/components/UsageChart';
import { isAccessLost, useAdminUser, useSaveUserLimits } from '@/hooks/useAdmin';
import { formatCount } from '@/libs/formatCount';
import { formatTime } from '@/libs/formatTime';
import { LimitEditsForm, useLimitEdits } from '@/components/LimitEdits';
import { NumberField } from '@/components/NumberField';
import { RoleDialog } from './components/RoleDialog';
import { Tag } from '@/components/Tag';

const USERS_URL = '/admin?tab=users';

/** "02/12/2026" in the browser's time zone. */
const dateOf = (iso: string) =>
  new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(
    new Date(iso),
  );

/** `/admin/users/<id>`: one account's usage, its own limits and its role. */
export function UserView({ id, currentUserId }: { id: string; currentUserId: string }) {
  const t = useTranslations('admin');
  const topBarSlot = useContext(TopBarSlotContext);
  const query = useAdminUser(id);
  const dialog = useDialog();
  const account = query.data;
  // Also after the account was shown: it may be gone since, or this admin's own role.
  const gone = isAccessLost(query.error);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {topBarSlot &&
        createPortal(
          <>
            <Link
              href={USERS_URL}
              className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex h-11 shrink-0 items-center rounded-sm px-1.5 text-sm focus-visible:outline-2"
            >
              {t('title')}
            </Link>
            {account && !gone && (
              <>
                <span aria-hidden="true" className="text-muted-foreground -mx-2 text-sm">
                  {' / '}
                </span>
                <span className="truncate px-1.5 text-sm font-medium">{account.user.email}</span>
              </>
            )}
          </>,
          topBarSlot,
        )}
      {gone ? (
        <AccountGone />
      ) : (
        <div className="mx-auto w-full max-w-[760px] px-4 pt-5 pb-12 min-[700px]:px-6 min-[700px]:pt-8">
          {account ? (
            <Account
              account={account}
              onChangeRole={
                account.user.id === currentUserId
                  ? undefined
                  : (button) => dialog.open('open', button)
              }
            />
          ) : (
            <LoadState
              failed={query.isError && !query.isFetching}
              message={t('accountLoadFailed')}
              onRetry={() => void query.refetch()}
            />
          )}
        </div>
      )}
      {/* Out here so that it can still say why when the account is gone. */}
      {dialog.shown && account && <RoleDialog user={account.user} onClose={dialog.close} />}
    </div>
  );
}

function AccountGone() {
  const t = useTranslations('admin');
  return (
    <div className="flex flex-1 items-center justify-center p-[var(--space-lg)]">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-xl font-semibold">{t('accountGoneTitle')}</h1>
        <p className="text-muted-foreground text-sm">{t('accountGoneBody')}</p>
        <Link href={USERS_URL} className={buttonVariants({ size: 'lg' })}>
          {t('accountGoneAction')}
        </Link>
      </div>
    </div>
  );
}

function Account({
  account: { user, today, limits, history },
  onChangeRole,
}: {
  account: AdminUserDetail;
  /** Absent on the admin's own account. */
  onChangeRole?: (button: HTMLElement) => void;
}) {
  const t = useTranslations('admin');
  const tUsage = useTranslations('usage');
  const isAdmin = user.role === 'admin';
  const own = new Set(limits.filter((l) => l.dailyTokens !== null).map((l) => l.modelId));

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold wrap-anywhere">{user.email}</h1>
          <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-2 text-sm">
            <span>{t('joined', { date: dateOf(user.createdAt) })}</span>
            <Tag strong={isAdmin}>{t(isAdmin ? 'roleAdmin' : 'roleUser')}</Tag>
          </div>
        </div>
        {onChangeRole && (
          <Button type="button" variant="ghost" onClick={(e) => onChangeRole(e.currentTarget)}>
            <Shield aria-hidden="true" />
            {t(isAdmin ? 'revokeAdmin' : 'grantAdmin')}
          </Button>
        )}
      </div>

      <section>
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold">{tUsage('today')}</h2>
          <span className="text-muted-foreground text-xs">
            {tUsage('resets', { time: formatTime(today.resetsAt) })}
          </span>
        </div>
        <UsageBars
          today={today}
          noteOf={(modelId) => own.has(modelId) && <Tag>{t('ownLimit')}</Tag>}
        />
      </section>

      <section className="mt-7">
        <OwnLimits userId={user.id} limits={limits} />
      </section>

      <section className="mt-7">
        <h2 className="mb-2.5 text-sm font-semibold">{tUsage('history')}</h2>
        <UsageChart history={history} emptyText={t('accountNoUsage')} />
      </section>
    </>
  );
}

function OwnLimits({ userId, limits }: { userId: string; limits: AdminUserDetail['limits'] }) {
  const t = useTranslations('admin');
  const id = useId();
  const edits = useLimitEdits(limits, useSaveUserLimits(userId));

  return (
    <LimitEditsForm edits={edits}>
      <h2 className="mb-2.5 text-sm font-semibold">{t('ownLimitsHeading')}</h2>
      <div className="border-border bg-surface divide-border divide-y rounded-md border">
        {limits.map((row) => {
          const boxId = `${id}-${row.modelId}`;
          const value = edits.valueOf(row);
          return (
            <div
              key={row.modelId}
              className="grid gap-2.5 px-4 py-3.5 min-[700px]:grid-cols-[1fr_300px] min-[700px]:items-center"
            >
              <div className="min-w-0">
                <Label htmlFor={boxId} className="gap-2">
                  <ProviderDot provider={row.provider} className="size-2.5" />
                  {row.label}
                </Label>
                <p id={`${boxId}-default`} className="text-muted-foreground mt-1 text-xs">
                  {row.defaultTokens === null
                    ? t('defaultUnlimited')
                    : t('defaultLimit', { limit: formatCount(row.defaultTokens) })}
                </p>
              </div>
              <div className="flex items-start gap-2">
                <NumberField
                  id={boxId}
                  unit={t('unit')}
                  placeholder={t('usesDefault')}
                  aria-describedby={`${boxId}-default`}
                  value={value}
                  onChange={(next) => edits.edit(row, next)}
                  className="flex-1"
                />
                {value !== null && (
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={t('dropOwnLimitLabel', { model: row.label })}
                    onClick={() => {
                      edits.edit(row, null);
                      // This button goes away, and the focus with it.
                      document.getElementById(boxId)?.focus();
                    }}
                    className="px-2.5"
                  >
                    {t('dropOwnLimit')}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-muted-foreground mx-0.5 mt-2 text-xs">{t('ownLimitsHint')}</p>
    </LimitEditsForm>
  );
}
