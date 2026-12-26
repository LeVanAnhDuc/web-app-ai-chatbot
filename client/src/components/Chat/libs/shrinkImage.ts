/** Longest side the models look at; more pixels only cost time. */
export const IMAGE_SIDE_MAX = 1568;
/** A PNG over this is a photo in the wrong format. */
const PNG_BYTES_MAX = 2 * 1024 * 1024;

/** PNG, JPEG, GIF and WebP begin with these, whatever the file is called. */
const MARKS = ['\x89PNG', '\xff\xd8\xff', 'GIF8', 'RIFF'];

/** SVG is text to a model, as it is to the server. */
export async function isPicture(file: Blob): Promise<boolean> {
  if (file.type.startsWith('image/')) return file.type !== 'image/svg+xml';
  const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 4).arrayBuffer()));
  return MARKS.some((mark) => start.startsWith(mark));
}

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));

/**
 * The picture drawn anew, at most IMAGE_SIDE_MAX wide and high. What a camera adds to a
 * file, such as the place, is gone with that. Null when this browser cannot read it.
 */
export async function shrinkImage(file: Blob): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
  const scale = Math.min(1, IMAGE_SIDE_MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  if (file.type !== 'image/jpeg') {
    const png = await encode(canvas, 'image/png');
    if (png && png.size <= PNG_BYTES_MAX) {
      bitmap.close();
      return png;
    }
    // JPEG knows no transparency: what is see-through would turn black.
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  bitmap.close();
  return encode(canvas, 'image/jpeg');
}
