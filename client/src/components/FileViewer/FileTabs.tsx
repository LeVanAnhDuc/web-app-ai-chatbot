'use client';

import { useTranslations } from 'next-intl';
import { Tabs } from 'radix-ui';
import type { FileFormat } from '@ai-chatbot/shared';
import { LoadState } from '@/components/LoadState';
import { PdfPages } from '@/components/PdfPages';
import { SheetGrid } from '@/components/SheetGrid';
import { WordPages } from '@/components/WordPages';
import { useFileContent, useFileText } from '@/hooks/useFileContent';

const TAB =
  'text-muted-foreground hover:text-foreground data-[state=active]:text-foreground data-[state=active]:border-primary focus-visible:outline-ring h-11 border-b-2 border-transparent px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2';
const PANE = 'flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden';

const VIEWS = { pdf: PdfPages, docx: WordPages, xlsx: SheetGrid };

function Original({ id, format }: { id: string; format: FileFormat }) {
  const t = useTranslations('files');
  const { data, isError, isFetching, refetch } = useFileContent(id);
  const View = VIEWS[format];
  if (data) return <View blob={data} />;
  return (
    <div className="px-3">
      <LoadState
        failed={isError && !isFetching}
        message={t('openFailed')}
        onRetry={() => void refetch()}
      />
    </div>
  );
}

/** What the AI reads of a file. */
export function FileText({ id, cut = false }: { id: string; cut?: boolean }) {
  const t = useTranslations('files');
  const { data, isError, isFetching, refetch } = useFileText(id);
  if (data === undefined) {
    return (
      <div className="px-3">
        <LoadState
          failed={isError && !isFetching}
          message={t('openFailed')}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={t('text')}
      className="bg-background focus-visible:outline-ring min-h-0 flex-1 overflow-auto p-4 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <pre className="mx-auto max-w-[860px] font-sans text-sm leading-6 break-words whitespace-pre-wrap">
        {data}
      </pre>
      {cut && (
        <p className="text-muted-foreground mx-auto mt-4 max-w-[860px] text-xs">{t('cut')}</p>
      )}
    </div>
  );
}

/** A file as it looks, and the text the AI reads of it. */
export function FileTabs({ id, format, cut }: { id: string; format: FileFormat; cut?: boolean }) {
  const t = useTranslations('files');
  return (
    <Tabs.Root defaultValue="original" className="flex min-h-0 flex-1 flex-col">
      <Tabs.List className="flex shrink-0 border-b">
        <Tabs.Trigger value="original" className={TAB}>
          {t('original')}
        </Tabs.Trigger>
        <Tabs.Trigger value="text" className={TAB}>
          {t('textTab')}
        </Tabs.Trigger>
      </Tabs.List>
      {/* Stays, so that the place in the file is kept. */}
      <Tabs.Content value="original" forceMount tabIndex={-1} className={PANE}>
        <Original id={id} format={format} />
      </Tabs.Content>
      <Tabs.Content value="text" tabIndex={-1} className={PANE}>
        <FileText id={id} cut={cut} />
      </Tabs.Content>
    </Tabs.Root>
  );
}
