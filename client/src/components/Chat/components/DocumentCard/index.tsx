'use client';

import { FileSpreadsheetIcon, FileTextIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { DocumentResult } from '@ai-chatbot/shared';
import { FileViewer } from '@/components/FileViewer';

/** A Word or Excel file the answer made or changed; opens it at that version. */
export function DocumentCard({ result }: { result: DocumentResult }) {
  const t = useTranslations('files');
  const { fileId, name, format, version, losses = [] } = result;
  const Icon = format === 'xlsx' ? FileSpreadsheetIcon : FileTextIcon;
  return (
    <div className="my-2 max-w-[420px]">
      <FileViewer file={{ id: fileId, name, format, kind: 'file', size: 0 }} version={version}>
        <button
          type="button"
          aria-label={t('open', { name })}
          className="bg-surface hover:bg-accent focus-visible:outline-ring flex w-full items-center gap-3 rounded-md border p-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <span className="bg-primary-tint text-primary flex size-11 shrink-0 items-center justify-center rounded-sm">
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{name}</span>
            <span className="text-muted-foreground block text-xs">
              {`${t(format)} · ${t('version', { number: String(version) })}`}
            </span>
          </span>
        </button>
      </FileViewer>
      {losses.length > 0 && (
        <p className="text-muted-foreground mt-1 text-xs">
          {t('cardLost', { list: losses.map((loss) => t(`lost.${loss}`)).join('; ') })}
        </p>
      )}
    </div>
  );
}
