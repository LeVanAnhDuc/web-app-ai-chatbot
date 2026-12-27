/** Hands a file to the browser to be saved under `name`. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Safari starts the download only after this turn.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
