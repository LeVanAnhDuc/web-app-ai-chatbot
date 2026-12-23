import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { buttonVariants } from '@/components/ui/button';

/** Shown when a project does not exist (any more): deleted, or not the visitor's. */
export function ProjectGone() {
  const t = useTranslations('projects');
  return (
    <div className="flex flex-1 items-center justify-center p-[var(--space-lg)]">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-xl font-semibold">{t('goneTitle')}</h1>
        <p className="text-muted-foreground text-sm">{t('goneBody')}</p>
        <Link href="/projects" className={buttonVariants({ size: 'lg' })}>
          {t('goneAction')}
        </Link>
      </div>
    </div>
  );
}
