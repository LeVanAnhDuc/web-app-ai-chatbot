'use client';

import { CheckIcon, CopyIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useCopy } from '../../hooks/useCopy';

/** Fenced code: language + copy header, horizontally scrolling body (MASTER "Messages"). */
export function CodeBlock({
  language,
  code,
  children,
}: {
  language: string | null;
  code: string;
  children: ReactNode;
}) {
  const t = useTranslations('chat');
  const { copied, copy } = useCopy();
  const Icon = copied ? CheckIcon : CopyIcon;

  return (
    <div className="bg-background my-3 overflow-hidden rounded-md border">
      <div className="text-muted-foreground flex min-h-11 items-center justify-between border-b pr-1 pl-3 text-xs">
        <span>{language ?? t('codeNoLanguage')}</span>
        <button
          type="button"
          onClick={() => copy(code)}
          className="hover:bg-accent text-foreground inline-flex min-h-11 items-center gap-1.5 rounded-sm px-3 text-xs transition-colors duration-150"
        >
          <Icon aria-hidden="true" className="size-3.5" />
          <span aria-live="polite">{copied ? t('copied') : t('copy')}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-sm leading-[22px]">{children}</pre>
    </div>
  );
}
