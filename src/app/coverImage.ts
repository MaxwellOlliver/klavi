import { isCoverImage } from '../engine/map/validate';

/** Covers are shrunk to fit this box (16:9, like the thumbnails), keeping their shape. */
const MAX_WIDTH = 960;
const MAX_HEIGHT = 540;
const QUALITY = 0.85;

/** What the cover file pickers accept. */
export const COVER_FILE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

export const isCoverFile = (file: File): boolean => /^image\/(png|jpeg|webp|gif)$/.test(file.type);

/**
 * Turn an image file into a map cover: shrunk to fit 960 × 540 and encoded as
 * a WebP data URL (JPEG where the browser can't write WebP), so it stays
 * small enough to live in the map. Throws with a readable message.
 */
export async function readCoverImage(file: File): Promise<string> {
  if (!isCoverFile(file)) throw new Error('covers can be PNG, JPEG, WebP or GIF images.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("the image couldn't be read.");
  }
  try {
    const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("the image couldn't be read.");
    ctx.fillStyle = '#05050c'; // under transparent parts, in case it ends up as JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let url = canvas.toDataURL('image/webp', QUALITY);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', QUALITY);
    if (!isCoverImage(url)) throw new Error('the image is too big, even shrunk.');
    return url;
  } finally {
    bitmap.close();
  }
}
