'use client';

import { Share2Icon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/libs/utils';
import { ShareForm, type ShareTarget } from './ShareForm';

/** Opens the link of a chat, or with `page` that of one version of a page in it (FR-54). */
export function ShareButton({ compact = false, ...target }: ShareTarget & { compact?: boolean }) {
  const t = useTranslations('share');
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        aria-label={target.page ? t('pageTitle') : t('chatTitle')}
        className={cn(
          'hover:bg-accent focus-visible:outline-ring inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors duration-150 focus-visible:outline-2',
          !compact && 'ml-auto min-[700px]:px-3',
        )}
      >
        <Share2Icon aria-hidden="true" className="size-4" />
        {!compact && <span className="hidden min-[700px]:inline">{t('button')}</span>}
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto min-[700px]:p-6"
      >
        <DialogTitle className="mb-2">{target.page ? t('pageTitle') : t('chatTitle')}</DialogTitle>
        <ShareForm {...target} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
