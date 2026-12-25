'use client';

import { useQueryClient } from '@tanstack/react-query';
import { TriangleAlertIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { installedKey } from '@/constants/queryKeys';

/** In an answer that needed an app nobody is logged in to any more. */
export function LostConnection({ name, pluginId }: { name: string; pluginId?: string }) {
  const t = useTranslations('plugins');
  const tChat = useTranslations('chat');
  const qc = useQueryClient();
  return (
    <div className="bg-destructive-tint border-destructive flex gap-2.5 rounded-md border-l px-4 py-3 text-sm">
      <TriangleAlertIcon aria-hidden="true" className="text-destructive mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p className="text-destructive font-medium wrap-anywhere">{tChat('lostApp', { name })}</p>
        <p>{t('lostHint')}</p>
        {pluginId && (
          <Button asChild variant="ghost" className="mt-1 -mb-2 -ml-4">
            {/* A new tab: the chat and the text in its box stay. */}
            <Link
              href={`/plugins/${pluginId}`}
              target="_blank"
              aria-label={`${t('reconnectOf', { name })} ${t('opensNewTab')}`}
              // It may be connected again when the "+" menu is next opened.
              onClick={() =>
                void qc.invalidateQueries({ queryKey: installedKey, refetchType: 'none' })
              }
            >
              {t('reconnect')}
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
