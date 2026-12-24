/** 4000 -> "4.000", the Vietnamese grouping, without depending on the runtime's locale data. */
export function formatCount(n: number | string): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
