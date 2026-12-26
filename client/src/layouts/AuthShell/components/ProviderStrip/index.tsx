import { useTranslations } from 'next-intl';

const PROVIDERS = [
  { key: 'gemini', dot: 'bg-provider-gemini' },
  { key: 'groq', dot: 'bg-provider-groq' },
  { key: 'openrouter', dot: 'bg-provider-openrouter' },
  { key: 'cloudflare', dot: 'bg-provider-cloudflare' },
  { key: 'vaaya', dot: 'bg-provider-vaaya' },
] as const;

/** Provider chips shown above the form heading below 1024px (MASTER §Auth). */
export function ProviderStrip() {
  const t = useTranslations('providers');
  return (
    <ul aria-label={t('label')} className="mb-5 flex flex-wrap gap-1.5">
      {PROVIDERS.map(({ key, dot }) => (
        <li
          key={key}
          className="bg-background inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium"
        >
          <span aria-hidden="true" className={`size-2.5 flex-none rounded-full ${dot}`} />
          {t(key)}
        </li>
      ))}
    </ul>
  );
}
