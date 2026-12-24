'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ChevronsUpDown, LogOut, Settings, Shield } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import type { PublicUser } from '@ai-chatbot/shared';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { apiFetch } from '@/lib/api';
import { markSigningOut } from '@/lib/conversations';
import { emailInitials } from '@/lib/initials';

/**
 * The sidebar footer: one row that opens the account menu above itself.
 *
 * Logging out fails closed: the session is only treated as ended once the server confirmed
 * it. On failure the user stays signed in, sees why, and can retry.
 */
export function AccountMenu({ user, onNavigate }: { user: PublicUser; onNavigate?: () => void }) {
  const t = useTranslations('app');
  const router = useRouter();
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const [failed, setFailed] = useState(false);

  async function logout() {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      busy.current = false;
      setFailed(true);
      return;
    }
    // Only once the server confirmed. A stream that ends from here on must not refetch the
    // list with the dead session.
    markSigningOut(queryClient);
    // Do not clear the cache here: the list is still
    // mounted, and a re-render would rebuild the query and call the API with the dead
    // session. Stop in-flight requests; QueryProvider clears the cache when it unmounts.
    await queryClient.cancelQueries();
    // Stay busy: the page is navigating away.
    router.replace('/login');
  }

  return (
    <div className="border-border relative border-t px-2 py-1.5">
      {failed ? (
        <p
          role="alert"
          className="bg-destructive-tint text-destructive absolute inset-x-2 bottom-full mb-1 rounded-sm px-3 py-2 text-sm"
        >
          {t('logoutFailed')}
        </p>
      ) : null}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          aria-label={t('account', { email: user.email })}
          className="hover:bg-ghost-hover data-[state=open]:bg-ghost-hover focus-visible:outline-ring flex h-[52px] w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-sm transition-colors duration-150 focus-visible:outline-2"
        >
          <span
            aria-hidden="true"
            className="bg-primary text-primary-foreground grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-semibold"
          >
            {emailInitials(user.email)}
          </span>
          <span className="min-w-0 flex-1 truncate">{user.email}</span>
          <ChevronsUpDown aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="w-[var(--radix-dropdown-menu-trigger-width)]"
        >
          <p className="text-muted-foreground truncate px-3 py-2 text-xs">{user.email}</p>
          <DropdownMenuItem asChild onSelect={onNavigate}>
            <Link href="/settings">
              <Settings aria-hidden="true" />
              {t('settings')}
            </Link>
          </DropdownMenuItem>
          {user.role === 'admin' && (
            <DropdownMenuItem asChild onSelect={onNavigate}>
              <Link href="/admin">
                <Shield aria-hidden="true" />
                {t('admin')}
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void logout()}>
            <LogOut aria-hidden="true" />
            {t('logout')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
