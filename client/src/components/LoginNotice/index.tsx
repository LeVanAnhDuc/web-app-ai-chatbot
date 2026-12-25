'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { goToAppLogin, loginDomain } from '@/libs/appLogin';

/**
 * The content of a dialog that says where the user will log in to an app nobody has checked.
 * The browser leaves only from here, for the address whose domain is shown. That address works
 * once, so a page that comes back from the browser's cache no longer offers it.
 */
export function LoginNotice({ address, onLater }: { address: string; onLater(): void }) {
  const t = useTranslations('plugins');
  const [leaving, setLeaving] = useState(false);
  const onPageShow = useEffectEvent((e: PageTransitionEvent) => {
    if (e.persisted) onLater();
  });
  useEffect(() => {
    const listener = (e: PageTransitionEvent) => onPageShow(e);
    window.addEventListener('pageshow', listener);
    return () => window.removeEventListener('pageshow', listener);
  }, []);
  return (
    <>
      <DialogTitle className="wrap-anywhere">
        {t('loginAt', { domain: loginDomain(address) ?? '' })}
      </DialogTitle>
      <DialogDescription className="mt-2">{t('loginNotice')}</DialogDescription>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onLater}>
          {t('later')}
        </Button>
        <Button
          type="button"
          // Not `disabled`: that would drop the focus while it runs.
          aria-disabled={leaving}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
          onClick={() => {
            if (!leaving) setLeaving(goToAppLogin(address));
          }}
        >
          {leaving && (
            <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          )}
          {t(leaving ? 'openingLogin' : 'continue')}
        </Button>
      </div>
    </>
  );
}

/** The same as a dialog of its own. Mount it to open it. */
export function LoginNoticeDialog({ address, onClose }: { address: string; onClose(): void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto min-[700px]:p-6">
        <LoginNotice address={address} onLater={onClose} />
      </DialogContent>
    </Dialog>
  );
}
