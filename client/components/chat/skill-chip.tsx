import { cn } from '@/lib/utils';

/** `/dich` as a label: in the composer, and at the start of a sent message that used it. */
export function SkillChip({ name, className }: { name: string; className?: string }) {
  return (
    <span
      className={cn(
        'bg-primary-tint text-primary inline-block max-w-full truncate rounded-sm px-2 py-0.5 align-bottom text-sm leading-[22px] font-semibold',
        className,
      )}
    >
      /{name}
    </span>
  );
}
