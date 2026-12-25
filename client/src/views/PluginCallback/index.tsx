'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { CUSTOM_TOOLS_MAX } from '@ai-chatbot/shared';
import { buttonVariants } from '@/components/ui/button';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';
import { replaceUrl } from '@/hooks/useLeaveGuard';
import { usePluginActions } from '@/hooks/usePlugins';
import { ApiError } from '@/libs/api';
import { apiErrorKey } from '@/libs/errorMessage';
import type { AuthCallbackInput } from '@/requests/plugins';

const PATH = '/plugins/callback';

interface Problem {
  title: string;
  body: string;
  /** Where the button leads: the app, or the marketplace when it is not known. */
  href: string;
  /** Another login would end the same way, so the button does not say "Thử lại". */
  final?: true;
}

/** What the app put in the address; null when there is no login to finish. */
function readLogin(params: Pick<URLSearchParams, 'get'>): AuthCallbackInput | null {
  const state = params.get('state');
  if (!state) return null;
  const of = (name: string) => params.get(name) ?? undefined;
  return { state, code: of('code'), iss: of('iss'), error: of('error') };
}

/** `/plugins/callback`: where an app sends the browser back to after its login. */
export function PluginCallbackView() {
  const t = useTranslations('plugins');
  const tAll = useTranslations();
  const router = useRouter();
  const topBarSlot = useContext(TopBarSlotContext);
  const { finishLogin } = usePluginActions();
  const params = useSearchParams();
  // Read once: the address is emptied right after.
  const [login] = useState(() => readLogin(params));
  // The login works once, and React mounts twice in development.
  const sent = useRef<ReturnType<typeof finishLogin> | null>(null);

  const expired: Problem = {
    title: t('callbackExpiredTitle'),
    body: t('callbackExpiredBody'),
    href: '/plugins',
  };
  const [problem, setProblem] = useState<Problem | null>(login ? null : expired);

  const onAnswer = useEffectEvent(
    ({ pluginId, result, reason, name }: Awaited<ReturnType<typeof finishLogin>>) => {
      const href = `/plugins/${pluginId}`;
      if (result === 'connected') {
        toast.success(name ? t('callbackDone', { name }) : t('callbackDoneUnnamed'));
        router.replace(href);
        return;
      }
      if (reason === 'TOOLS_LIMIT') {
        setProblem({
          title: t('callbackFailedTitle'),
          body: t('callbackToolsLimit', { max: CUSTOM_TOOLS_MAX }),
          href,
          final: true,
        });
        return;
      }
      const denied = result === 'denied';
      setProblem({
        title: t(denied ? 'callbackDeniedTitle' : 'callbackFailedTitle'),
        body: t(denied ? 'callbackDeniedBody' : 'callbackFailedBody'),
        href,
      });
    },
  );
  const onError = useEffectEvent((err: unknown) => {
    const isExpired = err instanceof ApiError && err.body?.code === 'PLUGIN_AUTH_EXPIRED';
    setProblem(
      isExpired
        ? expired
        : { title: t('callbackFailedTitle'), body: tAll(apiErrorKey(err)), href: '/plugins' },
    );
  });

  useEffect(() => {
    // The values are secrets. On a fresh load this runs before the router follows the native
    // history, so the address is emptied at once with the router's own state kept, and the
    // router, which would put its old address back later, is told as soon as it listens.
    window.history.replaceState(window.history.state, '', PATH);
    const tellRouter = setTimeout(() => replaceUrl(PATH), 0);

    let left = false;
    if (login) {
      sent.current ??= finishLogin(login);
      sent.current.then(
        (answer) => !left && onAnswer(answer),
        (err: unknown) => !left && onError(err),
      );
    }
    return () => {
      left = true;
      clearTimeout(tellRouter);
    };
  }, [login, finishLogin]);

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-[var(--space-lg)]">
      {topBarSlot &&
        createPortal(
          <span className="truncate px-1.5 text-sm font-medium">{t('title')}</span>,
          topBarSlot,
        )}
      {problem ? (
        <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
          <h1 className="text-xl font-semibold">{problem.title}</h1>
          <p className="text-muted-foreground text-sm">{problem.body}</p>
          <Link href={problem.href} className={buttonVariants({ size: 'lg' })}>
            {t(problem.final ? 'manage' : 'callbackRetry')}
          </Link>
        </div>
      ) : (
        <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
          {t('callbackBusy')}
        </p>
      )}
    </div>
  );
}
