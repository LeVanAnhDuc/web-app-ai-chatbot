'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PLUGINS_MAX, type InstalledPlugin, type InstallResult } from '@ai-chatbot/shared';
import { ApiError } from '@/libs/api';
import { goToAppLogin, loginDomain } from '@/libs/appLogin';
import { apiErrorKey } from '@/libs/errorMessage';

/** What to say when an app could not be installed or connected. */
export function usePluginErrorText(): (err: unknown) => string {
  const t = useTranslations();
  return (err) =>
    err instanceof ApiError && err.body?.code === 'LIMIT_REACHED'
      ? t('plugins.limitReached', { max: PLUGINS_MAX })
      : t(apiErrorKey(err));
}

/** State that is true until the browser has left. */
export function useLeaving() {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // "Back" from the login may show this page exactly as it was left.
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setLeaving(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);
  return [leaving, setLeaving] as const;
}

/**
 * Asks the server for the login of an app and leaves for it. For an app the user added by its
 * address nobody has checked where that is: `notice` then holds the address, for a
 * `LoginNoticeDialog`. Failures are shown as a toast.
 */
export function useAppLogin() {
  const errorText = usePluginErrorText();
  const [busy, setBusy] = useLeaving();
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Resolves with the app when it needs no login after all, else with null. */
  async function start(ask: () => Promise<InstallResult>): Promise<InstalledPlugin | null> {
    if (busy) return null;
    setBusy(true);
    try {
      const { plugin, authorizationUrl } = await ask();
      // The user went elsewhere in the meantime.
      if (!mounted.current) return null;
      if (authorizationUrl === undefined) {
        setBusy(false);
        return plugin;
      }
      const custom = plugin.catalogId === null;
      const followed = custom
        ? loginDomain(authorizationUrl) !== null
        : goToAppLogin(authorizationUrl);
      if (!followed) throw new ApiError(502, { code: 'PLUGIN_UNREACHABLE' });
      if (custom) {
        setBusy(false);
        setNotice(authorizationUrl);
      }
    } catch (err) {
      setBusy(false);
      toast.error(errorText(err));
    }
    return null;
  }

  return { busy, start, notice, closeNotice: () => setNotice(null) };
}
