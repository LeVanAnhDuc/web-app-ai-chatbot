import * as React from 'react';
import { cn } from '@/libs/utils';

// Specs: MASTER.md "Inputs (auth forms)" — 16px text, 44px height, input-border, radius-md.
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-11 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-base text-foreground transition-colors duration-150 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-40',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
