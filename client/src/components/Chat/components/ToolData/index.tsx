import { useId, type ReactNode } from 'react';

/** Data of an app under its title. Long data scrolls inside, also by keyboard. */
export function ToolData({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <div>
      <p id={titleId} className="text-muted-foreground text-xs">
        {title}
      </p>
      <div
        role="group"
        aria-labelledby={titleId}
        tabIndex={0}
        className="focus-visible:outline-ring max-h-60 overflow-y-auto rounded-sm wrap-anywhere whitespace-pre-wrap focus-visible:outline-2"
      >
        {children}
      </div>
    </div>
  );
}
