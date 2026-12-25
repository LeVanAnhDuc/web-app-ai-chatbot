import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/** What a settings tab shows until its data is there: loading, or the failure with a retry. */
export function LoadState({
  failed,
  message,
  onRetry,
}: {
  failed: boolean;
  message: string;
  onRetry(): void;
}) {
  const t = useTranslations('settings');
  if (!failed) {
    return (
      <p role="status" className="text-muted-foreground py-6 text-sm">
        {t('loading')}
      </p>
    );
  }
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 py-4 text-sm">
      <span className="text-destructive">{message}</span>
      <Button type="button" variant="outline" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
}
