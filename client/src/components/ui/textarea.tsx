import * as React from 'react';
import { cn } from '@/libs/utils';

// The multi-line twin of ui/input.tsx (MASTER "Inputs"): same border, radius and focus.
function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-[140px] w-full min-w-0 rounded-md border border-input bg-surface px-3.5 py-2.5 text-base text-foreground transition-colors duration-150 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-40',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
