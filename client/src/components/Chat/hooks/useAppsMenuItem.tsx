'use client';

import { LayoutGridIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ComposerMenuItem } from '../components/ComposerMenu';
import { ConversationApps, type ConversationAppsProps } from '../components/ConversationApps';

/** "Ứng dụng" in the "+" menu: how many are on, and the switches as its second step. */
export function useAppsMenuItem(
  apps: ConversationAppsProps,
  /** Why the next answer cannot use any app. */
  blocked: 'notWhileComparing' | 'notWithModel' | null,
): ComposerMenuItem {
  const t = useTranslations('plugins');
  const { plugins, anyInstalled, failed, off } = apps;
  const hint = blocked
    ? t(blocked)
    : failed
      ? t('loadFailed')
      : !plugins
        ? t('loading')
        : anyInstalled
          ? t('onCount', { count: plugins.filter((p) => !off.has(p.id)).length })
          : t('emptyInstalled');
  return {
    id: 'apps',
    icon: LayoutGridIcon,
    label: t('title'),
    hint,
    disabled: blocked !== null,
    page: { title: t('inChat'), content: <ConversationApps {...apps} /> },
  };
}
