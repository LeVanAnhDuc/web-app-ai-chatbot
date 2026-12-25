'use client';

import { useTranslations } from 'next-intl';

interface Suggestion {
  title: string;
  hint: string;
  prompt: string;
}

/** Four starter prompts for an empty chat; a click sends the prompt straight away. */
export function Suggestions({ onPick }: { onPick(text: string): void }) {
  const t = useTranslations('chat');
  const items = t.raw('suggestions') as Suggestion[];

  return (
    <ul
      aria-label={t('suggestionsLabel')}
      className="grid w-full max-w-[560px] gap-2 sm:grid-cols-2"
    >
      {items.map((item) => (
        <li key={item.title}>
          <button
            type="button"
            onClick={() => onPick(item.prompt)}
            className="bg-surface hover:bg-accent flex min-h-11 w-full flex-col items-start gap-0.5 rounded-md border px-4 py-3 text-left transition-colors duration-150"
          >
            <span className="text-sm font-medium">{item.title}</span>
            <span className="text-muted-foreground text-xs">{item.hint}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
