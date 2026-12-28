import sharp, { type Metadata, type Sharp } from 'sharp';
import { wrongFile } from './read-upload.ts';

export type Format = 'png' | 'jpeg' | 'webp' | 'svg';
const maxPixels = 40_000_000;

/**
 * Always drawn again here, whatever arrived: an SVG can carry scripts and a photo can say where
 * it was taken, and neither survives.
 */
export async function drawImage(bytes: Uint8Array, formats: Format[], ask: string, finish: (image: Sharp, format: Format) => Sharp): Promise<Uint8Array<ArrayBuffer>> {
  // The format comes from the content, not from the name or from what the browser says.
  const { format, width = 0, height = 0 } = await sharp(bytes, { limitInputPixels: false }).metadata().catch((): Partial<Metadata> => ({}));
  const known = formats.find((one) => one === format);
  if (!known) throw wrongFile(ask);
  if (width * height > maxPixels) throw wrongFile('La imagen es demasiado grande. Usa una de hasta 40 megapíxeles.');
  try {
    return new Uint8Array(await finish(sharp(bytes, { limitInputPixels: maxPixels }).rotate(), known).toBuffer());
  } catch {
    throw wrongFile('No pudimos abrir la imagen. Prueba con otra.');
  }
}
