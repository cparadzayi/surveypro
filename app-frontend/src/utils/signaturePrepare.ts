import { prepareLogo, type PreparedLogo } from '@/utils/logoPrepare';

/** A pixel this light (each channel at or above it) is paper, not ink. */
export const PAPER_FROM = 225;

/**
 * Makes paper-white pixels transparent in RGBA data, in place, so a scanned or photographed signature
 * sits on the receipt's signature line instead of covering it with a white box. Returns how many ink
 * (non-transparent) pixels are left.
 */
export function clearPaper(data: Uint8ClampedArray | number[], paperFrom = PAPER_FROM): number {
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] >= paperFrom && data[i + 1] >= paperFrom && data[i + 2] >= paperFrom) data[i + 3] = 0;
    else if (data[i + 3] > 0) ink++;
  }
  return ink;
}

/** Reads a signature image: crops its margins and shrinks it (prepareLogo), then clears the paper. */
export async function prepareSignature(file: File): Promise<PreparedLogo> {
  const cropped = await prepareLogo(file);
  const img = new Image();
  img.src = cropped.dataUrl;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = cropped.width; canvas.height = cropped.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot process images.');
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (!clearPaper(pixels.data)) throw new Error('No signature found in that image: it is blank or too faint.');
  ctx.putImageData(pixels, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
}
