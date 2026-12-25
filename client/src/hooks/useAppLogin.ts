'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PLUGINS_MAX, type InstalledPlugin, type InstallResult } from '@ai-chatbot/shared';
import { ApiError } from '@/libs/api';
import { goToAppLogin } from '@/libs/appLogin';
import { apiErrorKey } from '@/libs/errorMessage';

/** What to say when an app could not be installed or connected. */
export function usePluginErrorText(): (err: unknown) => string {
  const t = useTranslations();
  return (err) =>
    err instanceof ApiError && err.body?.code === 'LIMIT_REACHED'
      ? t('plugins.limitReached', { max: PLUGINS_MAX })
      : t(apiErrorKey(err));
}

/** Asks the server for the login of an app and leaves for it. Failures are shown as a toast. */
export function useAppLogin() {
  const errorText = usePluginErrorText();
  /** True until the browser has left. */
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    // "Back" from the login may show this page exactly as it was left.
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      mounted.current = false;
      window.removeEventListener('pageshow', onPageShow);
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
      if (!goToAppLogin(authorizationUrl)) throw new ApiError(502, { code: 'PLUGIN_UNREACHABLE' });
    } catch (err) {
      setBusy(false);
      toast.error(errorText(err));
    }
    return null;
  }

  return { busy, start };
}
