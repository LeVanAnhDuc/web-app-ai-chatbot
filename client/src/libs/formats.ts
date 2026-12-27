/** Region of each interface language: Vietnamese "4.000" and "7,9", English "4,000" and "7.9". */
const REGION: Record<string, string> = { vi: 'vi-VN', en: 'en-US' };

function create(locale: string) {
  const region = REGION[locale] ?? locale;
  const number = new Intl.NumberFormat(region, { maximumFractionDigits: 1 });
  const separator = number.formatToParts(1e6).find((part) => part.type === 'group')!.value;
  const vi = locale === 'vi';
  const date = new Intl.DateTimeFormat(region, {
    day: vi ? '2-digit' : 'numeric',
    month: vi ? '2-digit' : 'short',
    year: 'numeric',
  });
  const time = new Intl.DateTimeFormat(region, { hour: '2-digit', minute: '2-digit' });
  const utcDay = new Intl.DateTimeFormat(region, {
    day: vi ? '2-digit' : 'numeric',
    month: vi ? '2-digit' : 'short',
    timeZone: 'UTC',
  });

  return {
    /** Between thousands. */
    separator,

    /**
     * 4000 -> "4.000" and 7.87 -> "7,9". A string is digits still being typed: it is grouped
     * as it stands, leading zeros included.
     */
    formatCount: (n: number | string): string =>
      typeof n === 'string' ? n.replace(/\B(?=(\d{3})+(?!\d))/g, separator) : number.format(n),

    /** "340 KB", "1,2 MB". */
    formatSize(bytes: number): string {
      if (bytes < 1024) return `${bytes} B`;
      const kb = Math.round(bytes / 1024);
      return kb < 1024 ? `${kb} KB` : `${number.format(bytes / 1024 / 1024)} MB`;
    },

    /** The day of an instant, "02/12/2026" or "Dec 2, 2026", in the browser's time zone. */
    formatDate: (iso: string): string => date.format(new Date(iso)),

    /** "14:05 02/12/2026" or "02:05 PM Dec 2, 2026", in the browser's time zone. */
    formatDateTime: (iso: string): string =>
      `${time.format(new Date(iso))} ${date.format(new Date(iso))}`,

    /** "2026-12-24" -> "24/12" or "Dec 24". A day has no time zone, so it is read as UTC. */
    shortDay: (day: string): string =>
      vi ? day.split('-').slice(1).reverse().join('/') : utcDay.format(new Date(day)),
  };
}

const made = new Map<string, ReturnType<typeof create>>();

/** Kept, because an Intl formatter is slow to make. */
export function formatsOf(locale: string) {
  let formats = made.get(locale);
  if (!formats) made.set(locale, (formats = create(locale)));
  return formats;
}
