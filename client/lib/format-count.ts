const format = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** 4000 -> "4.000" and 7.87 -> "7,9", the Vietnamese way. */
export function formatCount(n: number): string {
  return format.format(n);
}
