import { useTranslations } from 'next-intl';

/** Shown instead of a tab once the server says this account is no longer an admin. */
export function AccessLost() {
  const t = useTranslations('admin');
  return (
    <p role="alert" className="py-6 text-sm">
      {t('accessLost')}
    </p>
  );
}
