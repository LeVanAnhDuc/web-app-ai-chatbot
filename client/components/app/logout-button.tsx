'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { markSigningOut } from '@/lib/conversations';

/**
 * Fails closed: the session is only treated as ended once the server confirmed it.
 * On failure the user stays signed in, sees why, and can retry. The alert is
 * positioned against the nearest `relative` ancestor (the sidebar footer).
 */
export function LogoutButton() {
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
    <>
      {failed ? (
        <p
          role="alert"
          className="bg-destructive-tint text-destructive absolute inset-x-2 bottom-full mb-1 rounded-sm px-3 py-2 text-sm"
        >
          {t('logoutFailed')}
        </p>
      ) : null}
      <button
        type="button"
        aria-label={t('logout')}
        title={t('logout')}
        onClick={logout}
        className="text-muted-foreground hover:bg-accent focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-sm transition-colors duration-150 focus-visible:outline-2"
      >
        <LogOut aria-hidden="true" className="size-4" />
      </button>
    </>
  );
}
