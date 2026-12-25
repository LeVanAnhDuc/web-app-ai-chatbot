import { useId, type ReactNode } from 'react';

/** A block of project settings: heading, one action at its right, content. */
export function Card({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="border-border bg-surface mt-3 rounded-md border pt-2 pr-2 pb-3.5 pl-4 text-sm first:mt-0"
    >
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h2 id={id} className="font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
