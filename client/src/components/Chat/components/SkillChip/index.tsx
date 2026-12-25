import { useTranslations } from 'next-intl';
import { cn } from '@/libs/utils';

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

/** The chip while the message is being written: pressing it drops the skill. */
export function SkillChipButton({
  name,
  onRemove,
  className,
}: {
  name: string;
  onRemove(): void;
  className?: string;
}) {
  const t = useTranslations('skills');
  const label = t('remove', { name });
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onRemove}
      className={cn(
        'focus-visible:outline-ring flex h-11 max-w-full shrink-0 items-center rounded-sm px-1 focus-visible:outline-2',
        className,
      )}
    >
      <SkillChip name={name} />
    </button>
  );
}
