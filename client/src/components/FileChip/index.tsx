'use client';

import { FileTextIcon, Loader2Icon, XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useFormats } from '@/hooks/useFormats';
import type { AttachmentInfo } from '@ai-chatbot/shared';
import { cn } from '@/libs/utils';
import { AttachmentImage, BlobImage } from '@/components/AttachmentImage';

const THUMB = 'size-10 shrink-0 rounded-sm object-cover';

/** The picture of an image, or a sign for any other file. */
export function FileThumb({ file: { id, kind } }: { file: AttachmentInfo }) {
  if (kind === 'image') return <AttachmentImage id={id} alt="" className={THUMB} />;
  return (
    <span className={cn(THUMB, 'bg-accent flex items-center justify-center')}>
      <FileTextIcon aria-hidden="true" className="text-muted-foreground size-5" />
    </span>
  );
}

/** A file of a message: its picture or a sign, its name, and a way to take it off. */
export function FileChip({
  name,
  info,
  picture = null,
  onRemove,
  className,
}: {
  name: string;
  /** Null while it is uploaded. */
  info: AttachmentInfo | null;
  picture?: Blob | null;
  onRemove?(): void;
  className?: string;
}) {
  const t = useTranslations('chat.files');
  const { formatSize } = useFormats();
  return (
    <div
      className={cn(
        'border-border bg-surface flex h-14 min-w-0 items-center gap-2 rounded-md border pl-2',
        !onRemove && 'pr-3',
        className,
      )}
    >
      {info === null ? (
        <span className={cn(THUMB, 'bg-accent flex items-center justify-center')}>
          <Loader2Icon
            aria-hidden="true"
            className="size-4 animate-spin motion-reduce:animate-none"
          />
        </span>
      ) : picture ? (
        <BlobImage blob={picture} alt="" className={THUMB} />
      ) : (
        <FileThumb file={info} />
      )}
      <span className="min-w-0 flex-1 text-left">
        <span title={name} className="block truncate text-sm">
          {name}
        </span>
        <span className="text-muted-foreground block truncate text-xs">
          {info === null ? t('uploading') : info.cut ? t('cut') : formatSize(info.size)}
        </span>
      </span>
      {onRemove && (
        <button
          type="button"
          aria-label={t('remove', { name })}
          onClick={onRemove}
          className="text-muted-foreground hover:bg-accent focus-visible:outline-ring flex size-11 shrink-0 items-center justify-center rounded-md transition-colors duration-150 focus-visible:outline-2"
        >
          <XIcon aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  );
}
