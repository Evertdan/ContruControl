import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { formatPhone } from '@/core/shared/contact';
import { formatMxn } from '@/core/shared/money';
import { reportError } from './monitor';
import type { Storage } from './storage';

// A change in how these pieces look has to raise the `layout` of each document that uses them, or the saved PDFs keep the old one.

/** What every document says about the company. */
export type Letterhead = { name: string; rfc: string | null; phone: string | null; address: string | null; header: string | null; footer: string | null; color: string; logo_key: string | null };
export const margin = 48;
export const [width, bottom] = [612 - margin * 2, 792 - 72]; // letter size, in points
export const [ink, soft, border] = ['#212B32', '#4A5667', '#DDE1E6'];
// The whole font, with the signs of a plan (≥, φ, →) and the letters of other languages.
const font = (weight: string) => join(process.cwd(), `app/fonts/Inter-${weight}.ttf`);

export function startPdf(title: string, author: string) {
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: margin, left: margin, right: margin, bottom: 72 }, bufferPages: true, lang: 'es-MX', info: { Title: title, Author: author } });
  const parts: Buffer[] = [];
  const done = new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    doc.on('data', (part: Buffer) => parts.push(part));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(parts))));
    doc.on('error', reject);
  });
  doc.registerFont('text', font('Regular')).registerFont('bold', font('Bold'));
  return {
    doc, done,
    style: (size: number, color: string = ink, weight: 'text' | 'bold' = 'text') => doc.font(weight).fontSize(size).fillColor(color),
    line: (y: number, color: string = border, thickness = 0.75) => doc.moveTo(margin, y).lineTo(margin + width, y).lineWidth(thickness).strokeColor(color).stroke(),
    /** Leaves this much room, in another page if it does not fit in this one. */
    room: (height: number) => { if (doc.y + height <= bottom) return false; doc.addPage(); return true; },
  };
}

/** The logo, ready to draw. A damaged one does not leave the company without its documents. */
export async function readLogo({ logo_key: key }: Letterhead, storage: Storage): Promise<Buffer | undefined> {
  if (!key) return undefined;
  const bytes = await storage.read(key, 10 * 1024 * 1024);
  if (!bytes) throw new Error('The file of the logo is not there');
  return (await sharp(bytes).resize(600, 240, { fit: 'inside', withoutEnlargement: true }).png().toBuffer().catch((error) => void reportError(error))) ?? undefined;
}

/** The photos, reduced to what the paper needs. */
export async function readPhotos(files: { storageKey: string; size: number }[], storage: Storage): Promise<Buffer[]> {
  const photos: Buffer[] = [];
  for (const { storageKey, size } of files) {
    const bytes = await storage.read(storageKey, size);
    if (!bytes) throw new Error('The file of a photo is not there');
    photos.push(await sharp(bytes).resize(1000, 700, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 78 }).toBuffer());
  }
  return photos;
}

export function drawCompany(doc: PDFKit.PDFDocument, company: Letterhead, logo?: Buffer): { top: number; end: number } {
  beams(doc, company.color);
  const top = 72;
  if (logo) doc.image(logo, margin, top, { fit: [150, 60] });
  doc.font('bold').fontSize(13).fillColor(ink).text(company.name, margin, logo ? top + 70 : top, { width: 280 });
  doc.font('text').fontSize(9).fillColor(soft);
  for (const detail of [company.rfc && `RFC: ${company.rfc}`, company.phone && `Tel. ${formatPhone(company.phone)}`, company.address, company.header]) if (detail) doc.text(detail, { width: 280 });
  return { top, end: doc.y };
}

export function drawFooters(doc: PDFKit.PDFDocument, company: Letterhead) {
  const { start, count } = doc.bufferedPageRange();
  for (let page = start; page < start + count; page += 1) {
    doc.switchToPage(page);
    doc.page.margins.bottom = 0; // or writing below the margin would add a page
    doc.font('text').fontSize(8).fillColor(soft).text([company.phone && formatPhone(company.phone), company.footer ?? 'Gracias por su confianza'].filter(Boolean).join(' · '), margin, 740, { width, align: 'center', height: 20, ellipsis: true });
    doc.text(`Generado por ContruControl · Página ${page + 1} de ${count}`, margin, 762, { width, align: 'center', lineBreak: false });
  }
}

type Pdf = ReturnType<typeof startPdf>;
type Column = { title: string; x: number; width: number; align: 'left' | 'right' };
/** Two in each line, whole: cutting one could hide what it proves. */
export function drawPhotos({ doc, room }: Pdf, photos: Buffer[]) {
  const [side, tall] = [(width - 10) / 2, 170];
  for (let i = 0; i < photos.length; i += 2) {
    room(tall + 12);
    const y = doc.y + 12;
    photos.slice(i, i + 2).forEach((photo, place) => doc.image(photo, margin + place * (side + 10), y, { fit: [side, tall], align: 'center', valign: 'center' }));
    doc.y = y + tall;
  }
}

export const money = (cents: number) => formatMxn(BigInt(cents));
export const percent = (rate: string) => `${Number((Number(rate) * 100).toFixed(4))} %`;
/** A number cut in two lines reads as another one: it gets smaller instead. */
const whole = (doc: PDFKit.PDFDocument, text: string, size: number, room: number) => { while (size > 5 && doc.fontSize(size).widthOfString(text) > room) size -= 0.5; return doc; };

/** The rows, with the headings again in each page. */
export function drawTable({ doc, style, line, room }: Pdf, columns: readonly Column[], color: string, rows: string[][]) {
  const row = (cells: string[], weight: 'text' | 'bold', height: number) => {
    const y = doc.y;
    columns.forEach(({ x, width: cell, align }, i) => {
      style(9.5, weight === 'bold' ? soft : ink, weight);
      if (align === 'right') whole(doc, cells[i]!, 9.5, cell);
      doc.text(cells[i]!, margin + x, y + 7, { width: cell, align });
    });
    doc.y = y + height;
  };
  const header = () => { row(columns.map(({ title }) => title), 'bold', 26); line(doc.y, color, 1.5); };
  room(80);
  header();
  for (const cells of rows) {
    style(9.5);
    const height = Math.max(...cells.map((cell, i) => doc.heightOfString(cell, { width: columns[i]!.width }))) + 14;
    if (room(height)) header();
    row(cells, 'text', height);
    line(doc.y);
  }
}

export function drawTotals({ doc, style, room }: Pdf, color: string, totals: [string, number][], total: number, name = 'Total') {
  room(totals.length * 18 + 60);
  doc.y += 12;
  const amount = (label: string, cents: number, size: number, weight: 'text' | 'bold') => {
    const y = doc.y;
    style(size, weight === 'bold' ? ink : soft, weight).text(label, margin + 250, y, { width: 126 });
    style(size, ink, weight);
    whole(doc, money(cents), size, 140).text(money(cents), margin + 376, y, { width: 140, align: 'right' });
    doc.y = y + size + 8;
  };
  for (const [label, cents] of totals) amount(label, cents, 10, 'text');
  doc.moveTo(margin + 250, doc.y).lineTo(margin + width, doc.y).lineWidth(1.5).strokeColor(color).stroke();
  doc.y += 8;
  amount(name, total, 15, 'bold');
}

/** The same data with the characters that the font can draw. What it cannot draw would leave a hole that nobody notices. */
export function readable<Data>(doc: PDFKit.PDFDocument, data: Data): Data {
  const { font: drawn } = (doc.font('text') as unknown as { _font: { font: { hasGlyphForCodePoint: (code: number) => boolean } } })._font;
  const has = (text: string) => [...text].every((char) => char === '\n' || drawn.hasGlyphForCodePoint(char.codePointAt(0)!));
  const draw = (char: string) => [char, char.normalize('NFKC'), char === '⌀' ? 'Ø' : '?'].find(has)!;
  const clean = (text: string) => {
    const known = text.normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Cf}\ufe0f]/gu, (char) => (has(char) && !/\p{Cf}/u.test(char) ? char : ''));
    return [...known].map(draw).join('').trim() || (text && '?');
  };
  return JSON.parse(JSON.stringify(data), (_, value) => (typeof value === 'string' ? clean(value) : value));
}

/** The band of beams of the brand, as the mockup shows it. */
function beams(doc: PDFKit.PDFDocument, color: string) {
  const [y, step, height] = [16, 36, 16];
  doc.lineWidth(0.5).strokeColor('#C3C9D1');
  for (const edge of [y, y + height]) doc.moveTo(0, edge).lineTo(612, edge);
  for (let x = 0; x < 612; x += step) doc.moveTo(x, y).lineTo(x + step / 2, y + height).lineTo(x + step, y);
  doc.stroke();
  doc.lineWidth(1.5).strokeColor(color);
  for (let x = 0; x < 612; x += step) doc.moveTo(x - 6, y).lineTo(x + 6, y).moveTo(x + 12, y + height).lineTo(x + 24, y + height);
  doc.stroke();
}
