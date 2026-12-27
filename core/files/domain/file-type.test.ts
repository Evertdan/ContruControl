import { expect, test } from 'vitest';
import { detectFileType } from './file-type';

const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

test.each([
  ['\xff\xd8\xff\xe0', 'image/jpeg'],
  ['\x89PNG\r\n\x1a\n', 'image/png'],
  ['RIFF\x10\0\0\0WEBPVP8 ', 'image/webp'],
  ['%PDF-1.7', 'application/pdf'],
  ['<?xml version="1.0"?>', 'application/xml'],
  ['\xef\xbb\xbf<?xml version="1.0"?>', 'application/xml'],
])('%j is %s', (content, type) => expect(detectFileType(bytes(content))).toBe(type));

test.each(['', '<html>', '<svg xmlns="x">', 'MZ\x90', 'PK\x03\x04', 'RIFF\x10\0\0\0WAVE', ' %PDF-1.7'])('%j is not accepted', (content) =>
  expect(detectFileType(bytes(content))).toBeUndefined());
