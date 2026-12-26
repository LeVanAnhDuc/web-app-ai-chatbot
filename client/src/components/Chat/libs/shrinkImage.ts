/** Longest side the models look at; more pixels only cost time. */
export const IMAGE_SIDE_MAX = 1568;
/** A PNG over this is a photo in the wrong format. */
const PNG_BYTES_MAX = 2 * 1024 * 1024;

/** SVG is text to a model, as it is to the server. */
export const isPicture = (file: Blob) =>
  file.type.startsWith('image/') && file.type !== 'image/svg+xml';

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
