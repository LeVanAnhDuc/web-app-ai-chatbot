import { useTranslations } from 'next-intl';

export function BrandMark() {
  const t = useTranslations('brand');
  return (
    <div className="flex h-10 items-center gap-2 text-[15px] font-semibold">
      <span
        aria-hidden="true"
        className="bg-primary grid size-[22px] place-items-center rounded-[7px]"
      >
        <span className="h-3 w-[3px] rounded-[2px] bg-white shadow-[5px_0_0_rgba(255,255,255,0.55)]" />
      </span>
      {t('name')}
    </div>
  );
}
