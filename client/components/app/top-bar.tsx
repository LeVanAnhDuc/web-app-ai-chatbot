import { Menu } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { BrandMark } from '@/components/brand-mark';
import { SheetTrigger } from '@/components/ui/sheet';

/** Below 1024px: replaces the fixed sidebar. Must render inside a <Sheet>. */
export function TopBar() {
  const t = useTranslations('app');
  return (
    <header className="border-border bg-background flex h-14 shrink-0 items-center gap-1 border-b px-2 lg:hidden">
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={t('openHistory')}
          className="hover:bg-accent focus-visible:outline-ring inline-flex size-11 items-center justify-center rounded-sm transition-colors duration-150 focus-visible:outline-2"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
      </SheetTrigger>
      <BrandMark />
    </header>
  );
}
