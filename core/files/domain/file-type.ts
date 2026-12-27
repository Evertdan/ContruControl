const megabyte = 1024 * 1024;
export const fileTypes = {
  'image/jpeg': megabyte,
  'image/png': megabyte,
  'image/webp': megabyte,
  'application/pdf': 10 * megabyte,
  'application/xml': 10 * megabyte,
} as const;
export type FileType = keyof typeof fileTypes;
export const maxImageSide = 1600;

const starts = (bytes: Uint8Array, text: string, at = 0) => [...text].every((char, index) => bytes[at + index] === char.charCodeAt(0));

/** The type its content really has, whatever its name or the browser says. */
export function detectFileType(bytes: Uint8Array): FileType | undefined {
  if (starts(bytes, '\xff\xd8\xff')) return 'image/jpeg';
  if (starts(bytes, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (starts(bytes, 'RIFF') && starts(bytes, 'WEBP', 8)) return 'image/webp';
  if (starts(bytes, '%PDF-')) return 'application/pdf';
  if (starts(bytes, '<?xml') || starts(bytes, '\xef\xbb\xbf<?xml')) return 'application/xml';
  return undefined;
}

/** Whether a PNG has texts, which can say where the photo was taken. They can be anywhere, even after the image. */
export function hasPngText(bytes: Uint8Array): boolean {
  if (detectFileType(bytes) !== 'image/png') return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Each block: 4 bytes of length, 4 of name, its content and 4 of checksum.
  for (let at = 8; at + 8 <= bytes.length; at += view.getUint32(at) + 12) {
    if (['tEXt', 'zTXt', 'iTXt'].some((name) => starts(bytes, name, at + 4))) return true;
  }
  return false;
}
