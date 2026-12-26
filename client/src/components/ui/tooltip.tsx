'use client';

import * as React from 'react';
import { Tooltip as TooltipPrimitive } from 'radix-ui';
import { cn } from '@/libs/utils';

/**
 * A short explanation of its one child, on hover and on keyboard focus. There is neither on a
 * touch screen: whatever has to be known there is said on the page too.
 */
export function Tooltip({
  text,
  children,
  className,
  ...props
}: { text: string; children: React.ReactNode } & Pick<
  React.ComponentProps<typeof TooltipPrimitive.Content>,
  'side' | 'align' | 'className'
>) {
  return (
    <TooltipPrimitive.Provider delayDuration={200}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            sideOffset={6}
            collisionPadding={8}
            className={cn(
              'bg-foreground text-background shadow-pop z-[60] max-w-64 rounded-md px-3 py-2 text-xs leading-relaxed',
              className,
            )}
            {...props}
          >
            {text}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
