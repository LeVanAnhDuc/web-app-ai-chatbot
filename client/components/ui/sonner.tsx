'use client';

import { Toaster as Sonner, type ToasterProps } from 'sonner';

/** One per app shell. The region label comes from the caller so it stays in messages/vi.json. */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      position="bottom-center"
      hotkey={[]}
      toastOptions={{
        classNames: {
          toast: '!bg-surface !text-foreground !border-border !rounded-md !shadow-float',
          error: '!text-destructive',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
