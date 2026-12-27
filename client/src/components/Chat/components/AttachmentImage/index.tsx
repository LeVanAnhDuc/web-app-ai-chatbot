'use client';

import { ImageOffIcon } from 'lucide-react';
import { useCallback } from 'react';
import { cn } from '@/libs/utils';
import { useAttachmentImage } from '@/hooks/useAttachmentImage';

export function BlobImage({
  blob,
  alt,
  className,
}: {
  blob: Blob;
  alt: string;
  className?: string;
}) {
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const url = URL.createObjectURL(blob);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [blob],
  );
  // next/image cannot optimise what only this page has.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={show} alt={alt} className={className} />;
}

/** An image of a message. Only its owner may load it, so it comes by `fetch`, not by `src`. */
export function AttachmentImage({
  id,
  alt,
  className,
}: {
  id: string;
  alt: string;
  className?: string;
}) {
  const { data, isError } = useAttachmentImage(id);
  if (data) return <BlobImage blob={data} alt={alt} className={className} />;
  return (
    <span
      role="img"
      aria-label={alt}
      className={cn('bg-accent text-muted-foreground flex items-center justify-center', className)}
    >
      {isError && <ImageOffIcon aria-hidden="true" className="size-5" />}
    </span>
  );
}
