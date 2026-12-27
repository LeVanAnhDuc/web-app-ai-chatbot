'use client';

import { AppWindowIcon, CheckIcon, CopyIcon, Link2OffIcon, MessageSquareIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ShareInfo } from '@ai-chatbot/shared';
import { LoadState } from '@/components/LoadState';
import { Button } from '@/components/ui/button';
import { useCopy } from '@/hooks/useCopy';
import { useFormats } from '@/hooks/useFormats';
import { useShareActions, useShares } from '@/hooks/useShares';
import { apiErrorKey } from '@/libs/errorMessage';
import { shareUrl } from '@/libs/shareUrl';

/** Every link of the account that is on. */
export function ShareList() {
  const t = useTranslations('share');
  const query = useShares();
  const lead = useRef<HTMLParagraphElement>(null);
  if (!query.data) {
    return (
      <LoadState
        failed={query.isError && !query.isFetching}
        message={t('loadFailed')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return (
    <div>
      <p ref={lead} tabIndex={-1} className="text-muted-foreground max-w-[62ch] text-sm">
        {t('listLead')}
      </p>
      {query.data.length === 0 ? (
        <div className="border-border mt-5 border-t py-8 text-center text-sm">
          <p className="font-medium">{t('empty')}</p>
          <p className="text-muted-foreground mt-1">{t('emptyHint')}</p>
        </div>
      ) : (
        <ul aria-label={t('listTitle')} className="border-border mt-5 border-t">
          {query.data.map((share) => (
            // The row goes, and the button in it: the focus stays in the list.
            <Row key={share.id} share={share} onGone={() => lead.current?.focus()} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ share, onGone }: { share: ShareInfo; onGone(): void }) {
  const t = useTranslations('share');
  const tAll = useTranslations();
  const { formatDateTime } = useFormats();
  const { turnOff } = useShareActions();
  const { copied, copy } = useCopy();
  const [busy, setBusy] = useState(false);
  const { id, token, conversationId, pageKey, files, sharedAt } = share;
  const title = share.title || t('untitled');
  const Icon = pageKey === null ? MessageSquareIcon : AppWindowIcon;
  const CopyStateIcon = copied ? CheckIcon : CopyIcon;

  async function off() {
    setBusy(true);
    try {
      await turnOff(id);
    } catch (err) {
      setBusy(false);
      toast.error(tAll(apiErrorKey(err)));
      return;
    }
    toast.success(t('turnedOff'));
    onGone();
  }

  return (
    <li className="border-border flex min-h-[64px] items-center gap-1 border-b py-1.5">
      <Link
        href={`/c/${conversationId}`}
        aria-label={t('openChat', { title })}
        className="hover:bg-accent focus-visible:outline-ring flex min-h-[52px] min-w-0 flex-1 items-center gap-3 rounded-md px-2 text-sm transition-colors duration-150 focus-visible:outline-2"
      >
        <Icon aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
        <span className="min-w-0">
          <span className="block truncate font-medium">{title}</span>
          <span className="text-muted-foreground block truncate text-xs">
            {[
              t(pageKey === null ? 'chat' : 'page'),
              files && t('withFiles'),
              formatDateTime(sharedAt),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
      </Link>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={copied ? t('copied') : t('copyOf', { title })}
        onClick={() => copy(shareUrl(token))}
      >
        <CopyStateIcon aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('offOf', { title })}
        title={t('off')}
        disabled={busy}
        onClick={() => void off()}
        className="text-muted-foreground"
      >
        <Link2OffIcon aria-hidden="true" />
      </Button>
    </li>
  );
}
