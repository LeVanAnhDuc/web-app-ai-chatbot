'use client';

import { useTranslations } from 'next-intl';
import type { AttachmentInfo } from '@ai-chatbot/shared';
import { AttachmentImage } from '@/components/AttachmentImage';
import { FileChip } from '@/components/FileChip';
import { FileViewer } from '@/components/FileViewer';

/** The files of a sent message, above its bubble. Each opens in full. */
export function MessageFiles({ files }: { files: AttachmentInfo[] }) {
  const t = useTranslations();
  return (
    <ul aria-label={t('chat.files.list')} className="flex max-w-[80%] flex-wrap justify-end gap-2">
      {files.map((file) => (
        <li key={file.id} className="max-w-full min-w-0">
          <FileViewer file={file}>
            <button
              type="button"
              aria-label={t('files.open', { name: file.name })}
              className="focus-visible:outline-ring block max-w-full rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {file.kind === 'image' ? (
                <AttachmentImage
                  id={file.id}
                  alt=""
                  className="border-border size-28 rounded-lg border object-cover min-[700px]:size-36"
                />
              ) : (
                <FileChip {...file} info={file} className="hover:bg-accent max-w-[260px]" />
              )}
            </button>
          </FileViewer>
        </li>
      ))}
    </ul>
  );
}
