const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** "340 KB", "1,2 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = Math.round(bytes / 1024);
  return kb < 1024 ? `${kb} KB` : `${number.format(bytes / 1024 / 1024)} MB`;
}
