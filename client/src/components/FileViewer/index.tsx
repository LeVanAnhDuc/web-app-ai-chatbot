'use client';

import { XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import type { AttachmentInfo } from '@ai-chatbot/shared';
import { AttachmentImage } from '@/components/AttachmentImage';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { DownloadButton, ICON } from './DownloadButton';
import { FileTabs, FileText } from './FileTabs';
import { OfficeFile } from './OfficeFile';

/**
 * What a sent file looks like, in full; Word and Excel can be changed there. `children` is
 * the button that opens it, `version` the one to begin with.
 */
export function FileViewer({
  file,
  version,
  children,
}: {
  file: AttachmentInfo;
  version?: number;
  children: ReactNode;
}) {
  const t = useTranslations('files');
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  /** What to do once the user agrees to lose what is not saved. */
  const [leaving, setLeaving] = useState<{ then(): void } | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  const leave = (then: () => void) => {
    if (dirty) setLeaving({ then });
    else then();
  };
  const close = () => {
    setDirty(false);
    setOpen(false);
  };

  const isImage = file.kind === 'image';
  const { format } = file;
  const isOffice = format === 'docx' || format === 'xlsx';
  return (
    <Dialog open={open} onOpenChange={(now) => (now ? setOpen(true) : leave(close))}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[96dvh] max-w-[min(1100px,96vw)] flex-col p-3"
      >
        <div className="mb-2 flex shrink-0 items-center gap-1 pl-1">
          <DialogTitle className="min-w-0 flex-1 truncate text-sm">{file.name}</DialogTitle>
          {(isImage || format === 'pdf') && <DownloadButton id={file.id} name={file.name} />}
          <DialogClose aria-label={t('close')} className={ICON}>
            <XIcon aria-hidden="true" className="size-4" />
          </DialogClose>
        </div>
        {isImage ? (
          <AttachmentImage
            id={file.id}
            alt={file.name}
            className="mx-auto max-h-[78vh] min-h-16 max-w-full object-contain"
          />
        ) : isOffice ? (
          <OfficeFile
            file={file}
            format={format}
            version={version}
            dirty={dirty}
            onDirty={setDirty}
            onLeave={leave}
          />
        ) : (
          <div className="flex h-[80dvh] min-h-0 flex-col">
            {format ? (
              <FileTabs id={file.id} format={format} cut={file.cut} />
            ) : (
              <FileText id={file.id} cut={file.cut} />
            )}
          </div>
        )}
        <AlertDialog open={leaving !== null} onOpenChange={(now) => !now && setLeaving(null)}>
          <AlertDialogContent>
            <AlertDialogTitle>{t('edit.leaveTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('edit.leaveBody')}</AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('edit.stay')}</AlertDialogCancel>
              <AlertDialogAction onClick={() => leaving?.then()}>
                {t('edit.leave')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
