'use client';

import { CheckIcon, CopyIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { codeMark, type ShareInfo } from '@ai-chatbot/shared';
import { LoadState } from '@/components/LoadState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useCopy } from '@/hooks/useCopy';
import { useFormats } from '@/hooks/useFormats';
import { useShareActions, useShares } from '@/hooks/useShares';
import { apiErrorKey } from '@/libs/errorMessage';
import { shareUrl } from '@/libs/shareUrl';

export interface ShareTarget {
  conversationId: string;
  /** One version of a page instead of the chat. */
  page?: { key: string; code: string };
  /** The page on screen has changes that are not saved. */
  unsaved?: boolean;
}

export function ShareForm(props: ShareTarget & { onClose(): void }) {
  const t = useTranslations('share');
  const { conversationId, page, unsaved } = props;
  const query = useShares(conversationId);
  const on = query.data?.find((s) => s.pageKey === (page?.key ?? null)) ?? null;
  return (
    <>
      <p className="text-muted-foreground text-sm">
        {t('lead')} {t(page ? 'pageOnly' : 'untilNow')}
      </p>
      {unsaved && <p className="mt-2 text-sm">{t('unsaved')}</p>}
      {query.data ? (
        // Starts again when the link is made or turned off.
        <Controls key={on?.id ?? 'none'} {...props} on={on} />
      ) : (
        <LoadState
          failed={query.isError && !query.isFetching}
          message={t('loadFailed')}
          onRetry={() => void query.refetch()}
        />
      )}
    </>
  );
}

function Controls({
  conversationId,
  page,
  on,
  onClose,
}: ShareTarget & { on: ShareInfo | null; onClose(): void }) {
  const t = useTranslations('share');
  const tAll = useTranslations();
  const { formatDateTime } = useFormats();
  const { share, turnOff } = useShareActions();
  const { copied, copy } = useCopy();
  const [files, setFiles] = useState(on?.files ?? false);
  const [busy, setBusy] = useState(false);
  const switchId = useId();

  async function run(work: () => Promise<unknown>, done?: string) {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      if (done) toast.success(done);
    } catch (err) {
      toast.error(tAll(apiErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }
  const make = () =>
    share(conversationId, {
      files: !page && files,
      ...(on && { renew: on.id }),
      ...(page && { page }),
    });
  const other = page !== undefined && on !== null && on.pageMark !== codeMark(page.code);
  const url = on && shareUrl(on.token);
  const CopyStateIcon = copied ? CheckIcon : CopyIcon;

  return (
    <div className="mt-4">
      {url && (
        <>
          <div className="flex gap-2">
            <Input
              readOnly
              value={url}
              aria-label={t('address')}
              onFocus={(e) => e.target.select()}
              className="h-11 min-w-0 flex-1 px-3 text-sm"
            />
            <Button
              type="button"
              variant={other ? 'outline' : 'default'}
              onClick={() => copy(url)}
              autoFocus={!other}
            >
              <CopyStateIcon aria-hidden="true" />
              {t(copied ? 'copied' : 'copy')}
            </Button>
          </div>
          <p className="text-muted-foreground mt-2 text-xs">
            {t('until', { time: formatDateTime(on.sharedAt) })}
          </p>
          {other && (
            <p role="status" className="mt-2 text-sm font-medium">
              {t('otherVersion')}
            </p>
          )}
        </>
      )}
      {!page && (
        <div className="mt-3 flex items-center justify-between gap-3">
          <label htmlFor={switchId} className="text-sm">
            <span className="block font-medium">{t('files')}</span>
            <span className="text-muted-foreground block text-xs">
              {on && files !== on.files ? t('filesChanged') : t('filesHint')}
            </span>
          </label>
          <Switch id={switchId} checked={files} onCheckedChange={setFiles} disabled={busy} />
        </div>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {on ? (
          <>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => void run(() => turnOff(on.id), t('turnedOff'))}
              className="text-destructive mr-auto"
            >
              {t('off')}
            </Button>
            <Button
              type="button"
              variant={other ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => void run(make, t('renewed'))}
            >
              {t('renew')}
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('close')}
            </Button>
            <Button type="button" disabled={busy} onClick={() => void run(make)}>
              {t('create')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
