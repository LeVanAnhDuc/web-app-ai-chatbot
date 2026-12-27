import { useTranslations } from 'next-intl';

export function BrandMark() {
  const t = useTranslations('brand');
  return (
    <div className="flex h-10 items-center gap-2 text-[15px] font-semibold">
      <span
        aria-hidden="true"
        className="bg-primary grid size-[22px] place-items-center rounded-[7px]"
      >
        <span className="h-3 w-[3px] rounded-[2px] bg-on-primary shadow-[5px_0_0_color-mix(in_srgb,var(--color-on-primary)_55%,transparent)]" />
      </span>
      {t('name')}
    </div>
  );
}
