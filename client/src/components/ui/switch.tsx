'use client';

import * as React from 'react';
import { Switch as SwitchPrimitive } from 'radix-ui';
import { cn } from '@/libs/utils';

// MASTER.md "Switch": a 36x20 track inside a 44px hit area.
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'group focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-sm focus-visible:outline-2',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="bg-input group-data-[state=checked]:bg-primary flex h-5 w-9 items-center rounded-full p-0.5 transition-colors duration-150"
      >
        <SwitchPrimitive.Thumb className="bg-surface size-4 rounded-full transition-transform duration-150 data-[state=checked]:translate-x-4 motion-reduce:transition-none" />
      </span>
    </SwitchPrimitive.Root>
  );
}

export { Switch };
