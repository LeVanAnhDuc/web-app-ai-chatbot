'use client';

import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/libs/utils';

/** The tools of an editor; on a phone the row scrolls. */
export function EditorBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b py-1"
    >
      {children}
    </div>
  );
}

/** One tool: an icon with a name, `pressed` when it applies where the cursor is. */
export function EditorButton({
  label,
  pressed,
  className,
  children,
  ...props
}: { label: string; pressed?: boolean } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      // The cursor stays where it is in the text.
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        'hover:bg-accent aria-pressed:bg-primary-tint aria-pressed:text-primary focus-visible:outline-ring flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-sm px-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:opacity-40 disabled:hover:bg-transparent [&_svg]:size-4',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export const EditorGap = () => (
  <span aria-hidden="true" className="bg-border mx-1 h-6 w-px shrink-0" />
);
