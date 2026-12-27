'use client';

import { Toaster as Sonner, type ToasterProps } from 'sonner';

/** One per app shell. The region label comes from the caller so it stays in locales/vi. */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="bottom-center"
      hotkey={[]}
      toastOptions={{
        classNames: {
          toast: '!bg-surface !text-foreground !border-border !rounded-md !shadow-float',
          error: '!text-destructive',
          // Its own colour is for a light toast.
          description: '!text-muted-foreground',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
