'use client';

import { DownloadIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useFileContent } from '@/hooks/useFileContent';
import { saveBlob } from '@/libs/saveBlob';

export const ICON =
  'hover:bg-accent focus-visible:outline-ring flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-2';

export function DownloadButton({ id, name }: { id: string; name: string }) {
  const t = useTranslations('files');
  const { data } = useFileContent(id);
  return (
    <button
      type="button"
      aria-label={t('download')}
      disabled={!data}
      onClick={() => data && saveBlob(data, name)}
      className={`${ICON} disabled:opacity-50`}
    >
      <DownloadIcon aria-hidden="true" className="size-4" />
    </button>
  );
}
