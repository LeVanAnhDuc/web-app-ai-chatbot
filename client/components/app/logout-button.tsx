'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useRef } from 'react';
import { apiFetch } from '@/lib/api';

export function LogoutButton() {
  const t = useTranslations('app');
  const router = useRouter();
  const busy = useRef(false);

  async function logout() {
    if (busy.current) return;
    busy.current = true;
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Network failure: cookies may remain, which is acceptable — the user asked
      // to leave, and the next request with a dead session lands on /login anyway.
    }
    router.replace('/login');
  }

  return (
    <button
      type="button"
      aria-label={t('logout')}
      title={t('logout')}
      onClick={logout}
      className="text-muted-foreground hover:bg-accent focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-sm transition-colors duration-150 focus-visible:outline-2"
    >
      <LogOut aria-hidden="true" className="size-4" />
    </button>
  );
}
