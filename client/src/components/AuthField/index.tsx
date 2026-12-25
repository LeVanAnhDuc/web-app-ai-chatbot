import { CircleAlert, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode, Ref } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/libs/utils';

interface AuthFieldProps extends Omit<ComponentProps<'input'>, 'id' | 'ref'> {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Field-level error, shown under the input and linked via aria-describedby. */
  error?: ReactNode;
  /** Mark the input invalid without per-field text (the form-level alert explains). */
  invalid?: boolean;
  /** Extra element ids (e.g. a rules list) appended to aria-describedby. */
  describedBy?: string;
  /** Rendered at the input's right edge (e.g. the show/hide button). */
  trailing?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
}

/** Label above, 48px input with a leading icon, error below (MASTER §Inputs, §Auth). */
export function AuthField({
  id,
  label,
  icon: Icon,
  error,
  invalid,
  describedBy,
  trailing,
  inputRef,
  className,
  ...props
}: AuthFieldProps) {
  const errorId = `${id}-error`;
  const described = [error ? errorId : null, describedBy].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Icon
          aria-hidden="true"
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2"
        />
        <Input
          id={id}
          ref={inputRef}
          aria-invalid={error || invalid ? true : undefined}
          aria-describedby={described || undefined}
          className={cn(
            'h-12 pl-11 aria-invalid:focus-visible:border-destructive focus-visible:border-primary focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-primary)_18%,transparent)] focus-visible:outline-0',
            trailing ? 'pr-12' : null,
            className,
          )}
          {...props}
        />
        {trailing}
      </div>
      {error ? (
        <p className="text-destructive flex items-start gap-1.5 text-sm">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
          <span id={errorId}>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
