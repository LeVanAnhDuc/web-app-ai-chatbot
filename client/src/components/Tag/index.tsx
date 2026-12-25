import type { ReactNode } from 'react';
import { cn } from '@/libs/utils';

/** A word about a row. `strong` is for the one that matters, such as "Admin". */
export function Tag({ strong = false, children }: { strong?: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center rounded-sm px-2 text-xs whitespace-nowrap',
        strong
          ? 'bg-primary-tint text-primary font-semibold'
          : 'border-border text-muted-foreground border font-medium',
      )}
    >
      {children}
    </span>
  );
}
