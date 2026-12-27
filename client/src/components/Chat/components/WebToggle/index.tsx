'use client';

import { GlobeIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { cn } from '@/libs/utils';

export interface WebToggleProps {
  on: boolean;
  /** Why the next answer cannot search. The choice is kept for when it can. */
  blocked: string | null;
  onChange(on: boolean): void;
}

/** "Tìm web" beside the "+" of the composer (FR-35). */
export function WebToggle({ on, blocked, onChange }: WebToggleProps) {
  const t = useTranslations('chat');
  const active = on && blocked === null;
  return (
    <button
      type="button"
      aria-label={t('web.toggle')}
      aria-pressed={active}
      // Not `disabled`: a press says why, also on a touch screen.
      aria-disabled={blocked !== null}
      title={blocked ?? t('web.hint')}
      onClick={() => (blocked === null ? onChange(!on) : toast(blocked))}
      className={cn(
        'focus-visible:outline-ring flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-sm transition-colors duration-150 focus-visible:outline-2',
        active
          ? 'bg-primary-tint text-primary px-3 font-medium'
          : 'text-muted-foreground hover:bg-accent',
        blocked !== null && 'opacity-50',
      )}
    >
      <GlobeIcon aria-hidden="true" className="size-5" />
      {active && <span className="hidden sm:inline">{t('web.toggle')}</span>}
    </button>
  );
}
