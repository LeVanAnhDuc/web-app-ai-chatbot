'use client';

import { XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AttachmentInfo } from '@ai-chatbot/shared';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { AttachmentImage } from '../AttachmentImage';
import { FileChip } from '../FileChip';

/** The files of a sent message, above its bubble. An image opens in full. */
export function MessageFiles({ files }: { files: AttachmentInfo[] }) {
  const t = useTranslations('chat.files');
  return (
    <ul aria-label={t('list')} className="flex max-w-[80%] flex-wrap justify-end gap-2">
      {files.map((file) => (
        <li key={file.id} className="max-w-full min-w-0">
          {file.kind === 'image' ? (
            <Dialog>
              <DialogTrigger
                aria-label={t('open', { name: file.name })}
                className="border-border focus-visible:outline-ring block overflow-hidden rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <AttachmentImage
                  id={file.id}
                  alt=""
                  className="size-28 object-cover min-[700px]:size-36"
                />
              </DialogTrigger>
              <DialogContent aria-describedby={undefined} className="max-w-[min(1100px,96vw)] p-3">
                <div className="mb-2 flex items-center gap-2 pl-1">
                  <DialogTitle className="min-w-0 flex-1 truncate text-sm">{file.name}</DialogTitle>
                  <DialogClose
                    aria-label={t('close')}
                    className="hover:bg-accent focus-visible:outline-ring flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-2"
                  >
                    <XIcon aria-hidden="true" className="size-4" />
                  </DialogClose>
                </div>
                <AttachmentImage
                  id={file.id}
                  alt={file.name}
                  className="mx-auto max-h-[78vh] min-h-16 max-w-full object-contain"
                />
              </DialogContent>
            </Dialog>
          ) : (
            <FileChip {...file} info={file} className="max-w-[260px]" />
          )}
        </li>
      ))}
    </ul>
  );
}
