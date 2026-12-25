import { cn } from '@/libs/utils';

/** The sign of an app: its first letter, never a logo. The name always stands beside it. */
export function PluginTile({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'border-border bg-background text-foreground inline-flex shrink-0 items-center justify-center rounded-sm border font-semibold',
        size === 'md' ? 'size-10 text-base' : 'size-7 text-xs',
      )}
    >
      {Array.from(name)[0]?.toUpperCase()}
    </span>
  );
}
