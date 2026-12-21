import { CircleAlert } from 'lucide-react';

/** Form-level error panel (MASTER "Error panel"): says what happened and what to do. */
export function FormAlert({ title, children }: { title: string; children: string }) {
  return (
    <div
      role="alert"
      className="bg-destructive-tint border-destructive flex gap-2.5 rounded-r-md border-l-[3px] px-3.5 py-3"
    >
      <CircleAlert aria-hidden="true" className="text-destructive mt-0.5 size-[18px] flex-none" />
      <div className="text-sm">
        <p className="text-destructive font-semibold">{title}</p>
        <p className="text-foreground">{children}</p>
      </div>
    </div>
  );
}
