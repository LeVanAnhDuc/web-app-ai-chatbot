import { useTranslations } from 'next-intl';
import { useId } from 'react';
import type { WebPage } from '@ai-chatbot/shared';

const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** The web pages under an answer (FR-35). */
export function Sources({ pages }: { pages: WebPage[] }) {
  const t = useTranslations('chat');
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-3 text-sm">
      <h3 id={titleId} className="text-muted-foreground text-xs font-medium">
        {t('web.sources')}
      </h3>
      <ul className="mt-1">
        {pages.map(({ title, url }) => (
          <li key={url}>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:bg-accent focus-visible:outline-ring -mx-2 flex min-h-11 flex-col justify-center rounded-md px-2 py-1 focus-visible:outline-2 sm:flex-row sm:items-center sm:justify-start sm:gap-2"
            >
              <span className="max-w-full truncate">{title}</span>
              <span className="text-muted-foreground max-w-full shrink-0 truncate text-xs">
                {hostOf(url)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
