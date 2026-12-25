const format = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/**
 * 4000 -> "4.000" and 7.87 -> "7,9", the Vietnamese way. A string is digits still being typed:
 * it is grouped as it stands, leading zeros included.
 */
export function formatCount(n: number | string): string {
  return typeof n === 'string' ? n.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : format.format(n);
}
