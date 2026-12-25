import { Menu, SquarePen } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { BrandMark } from '@/components/BrandMark';
import { SheetTrigger } from '@/components/ui/sheet';
import { startNewChatOnClick } from '@/hooks/useNewChat';

/**
 * Always visible. Below 1024px it also holds the history and new-chat buttons (the fixed
 * sidebar is gone); `slotRef` receives the element the page fills with its title.
 * Must render inside a <Sheet>.
 */
export function TopBar({ slotRef }: { slotRef?: (el: HTMLElement | null) => void }) {
  const t = useTranslations('app');
  return (
    <header className="border-border bg-background flex h-14 shrink-0 items-center gap-1 border-b px-2">
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={t('openHistory')}
          className="hover:bg-accent focus-visible:outline-ring inline-flex size-11 items-center justify-center rounded-sm transition-colors duration-150 focus-visible:outline-2 lg:hidden"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
      </SheetTrigger>
      <div className="hidden min-[700px]:block lg:hidden">
        <BrandMark />
      </div>
      <div ref={slotRef} className="flex min-w-0 flex-1 items-center gap-2 lg:px-4" />
      <Link
        href="/"
        aria-label={t('newChat')}
        onClick={startNewChatOnClick}
        className="hover:bg-accent focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-sm transition-colors duration-150 focus-visible:outline-2 lg:hidden"
      >
        <SquarePen aria-hidden="true" className="size-5" />
      </Link>
    </header>
  );
}
