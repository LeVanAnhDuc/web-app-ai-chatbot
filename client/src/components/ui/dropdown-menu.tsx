'use client';

import * as React from 'react';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';
import { cn } from '@/libs/utils';

// shadcn-style wrappers over the Radix umbrella package. Menu spec: MASTER.md "Menus".

function DropdownMenu(props: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  return <DropdownMenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

function DropdownMenuTrigger(props: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return <DropdownMenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

/** Rendered in a portal, so no scroll container or sidebar edge can clip it. */
function DropdownMenuContent({
  className,
  sideOffset = 4,
  collisionPadding = 8,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'z-50 min-w-52 overflow-hidden rounded-md border border-border bg-surface p-1 text-foreground shadow-float data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none',
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

function DropdownMenuItem({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  variant?: 'default' | 'destructive';
}) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-variant={variant}
      className={cn(
        'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-sm px-3 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0',
        variant === 'destructive'
          ? 'text-destructive data-[highlighted]:bg-destructive-tint [&_svg]:text-destructive'
          : 'text-foreground data-[highlighted]:bg-accent [&_svg]:text-muted-foreground',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      {...props}
    />
  );
}

/** A row that is a switch (MASTER.md "Switch"). Pressing it leaves the menu open. */
function DropdownMenuSwitchItem({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>, 'onSelect'>) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-switch-item"
      className={cn(
        'group text-foreground data-[highlighted]:bg-accent focus-visible:outline-ring flex min-h-11 cursor-pointer items-center gap-2.5 rounded-sm pl-3 text-sm outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2',
        className,
      )}
      onSelect={(e) => e.preventDefault()}
      {...props}
    >
      {children}
      <span aria-hidden="true" className="ml-auto flex size-11 items-center justify-center">
        <span className="bg-input group-data-[state=checked]:bg-primary flex h-5 w-9 items-center rounded-full p-0.5 transition-colors duration-150">
          <span className="bg-surface size-4 rounded-full transition-transform duration-150 group-data-[state=checked]:translate-x-4 motion-reduce:transition-none" />
        </span>
      </span>
    </DropdownMenuPrimitive.CheckboxItem>
  );
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn('bg-border -mx-1 my-1 h-px', className)}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSwitchItem,
  DropdownMenuSeparator,
};
