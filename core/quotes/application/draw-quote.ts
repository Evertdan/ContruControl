import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { formatPhone } from '@/core/shared/contact';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import type { PrintedQuote } from '@/db/quotes';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 1;

const margin = 48;
const [width, bottom] = [612 - margin * 2, 792 - 72]; // letter size, in points
const [ink, soft, border] = ['#212B32', '#4A5667', '#DDE1E6'];
// The whole font, with the signs of a plan (≥, φ, →) and the letters of other languages.
const font = (weight: string) => join(process.cwd(), `app/fonts/Inter-${weight}.ttf`);
const money = (cents: number) => formatMxn(BigInt(cents));
const percent = (rate: string) => `${Number((Number(rate) * 100).toFixed(4))} %`;

const columns = [
  { title: 'Concepto', x: 0, width: 196, align: 'left' },
  { title: 'Unidad', x: 206, width: 54, align: 'left' },
  { title: 'Cantidad', x: 262, width: 66, align: 'right' },
  { title: 'Precio unitario', x: 332, width: 88, align: 'right' },
  { title: 'Importe', x: 424, width: 92, align: 'right' },
] as const;

export function drawQuote(saved: PrintedQuote, logo?: Buffer): Promise<Uint8Array<ArrayBuffer>> {
  const name = saved.folio ?? 'Borrador';
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: margin, left: margin, right: margin, bottom: 72 }, bufferPages: true, lang: 'es-MX', info: { Title: `${name} · ${saved.project_name}`, Author: saved.company.name } });
  const parts: Buffer[] = [];
  const done = new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    doc.on('data', (part: Buffer) => parts.push(part));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(parts))));
    doc.on('error', reject);
  });
  doc.registerFont('text', font('Regular')).registerFont('bold', font('Bold'));
  const quote = readable(doc, saved);
  const { company } = quote;
  const style = (size: number, color: string = ink, weight: 'text' | 'bold' = 'text') => doc.font(weight).fontSize(size).fillColor(color);
  const line = (y: number, color: string = border, thickness = 0.75) => doc.moveTo(margin, y).lineTo(margin + width, y).lineWidth(thickness).strokeColor(color).stroke();
  /** A number cut in two lines reads as another one: it gets smaller instead. */
  const whole = (text: string, size: number, room: number) => { while (size > 5 && doc.fontSize(size).widthOfString(text) > room) size -= 0.5; return doc; };
  /** Leaves this much room, in another page if it does not fit in this one. */
  const room = (height: number) => { if (doc.y + height <= bottom) return false; doc.addPage(); return true; };

  beams(doc, company.color);
  const top = 72;
  let left = top;
  if (logo) {
    doc.image(logo, margin, top, { fit: [150, 60] });
    left += 70;
  }
  style(13, ink, 'bold').text(company.name, margin, left, { width: 280 });
  style(9, soft);
  for (const detail of [company.rfc && `RFC: ${company.rfc}`, company.phone && `Tel. ${formatPhone(company.phone)}`, company.address, company.header]) if (detail) doc.text(detail, { width: 280 });
  const companyEnd = doc.y;
  const right = { width: 200, align: 'right' } as const;
  style(9, soft).text('Cotización', margin + width - 200, top, right);
  style(15, ink, 'bold').text(name, right);
  style(9, soft).text(`Emitida el ${formatDay(quote.issued_on)}`, right);
  doc.text(quote.expires_on ? `Válida hasta el ${formatDay(quote.expires_on)}` : `Válida por ${quote.validity_days} días desde que se comparta`, right);

  style(18, ink, 'bold').text(quote.project_name, margin, Math.max(companyEnd, doc.y) + 24, { width });
  if (quote.client_name) style(10, soft).text(`Preparada para ${quote.client_name}`, { width });
  doc.moveDown(1.2);

  const row = (cells: string[], weight: 'text' | 'bold', height: number) => {
    const y = doc.y;
    columns.forEach(({ x, width: cell, align }, i) => {
      style(9.5, weight === 'bold' ? soft : ink, weight);
      if (align === 'right') whole(cells[i]!, 9.5, cell);
      doc.text(cells[i]!, margin + x, y + 7, { width: cell, align });
    });
    doc.y = y + height;
  };
  const header = () => { row(columns.map(({ title }) => title), 'bold', 26); line(doc.y, company.color, 1.5); };
  room(80);
  header();
  for (const item of quote.items) {
    const cells = [item.name, item.unit, item.quantity, money(item.unit_price_cents), money(item.total_cents)];
    style(9.5);
    const height = Math.max(...cells.map((cell, i) => doc.heightOfString(cell, { width: columns[i]!.width }))) + 14;
    if (room(height)) header();
    row(cells, 'text', height);
    line(doc.y);
  }

  const totals: [string, number][] = [['Subtotal', quote.subtotal_cents], [`IVA ${percent(quote.tax_rate)}`, quote.tax_cents]];
  if (quote.rounding_cents !== 0) totals.unshift(['Ajuste por redondeo', quote.rounding_cents]);
  room(totals.length * 18 + 60);
  doc.y += 12;
  const amount = (label: string, cents: number, size: number, weight: 'text' | 'bold') => {
    const y = doc.y;
    style(size, weight === 'bold' ? ink : soft, weight).text(label, margin + 250, y, { width: 126 });
    style(size, ink, weight);
    whole(money(cents), size, 140).text(money(cents), margin + 376, y, { width: 140, align: 'right' });
    doc.y = y + size + 8;
  };
  for (const [label, cents] of totals) amount(label, cents, 10, 'text');
  doc.moveTo(margin + 250, doc.y).lineTo(margin + width, doc.y).lineWidth(1.5).strokeColor(company.color).stroke();
  doc.y += 8;
  amount('Total', quote.total_cents, 15, 'bold');

  const note = (title: string, text: string) => {
    room(48);
    style(10, ink, 'bold').text(title, margin, doc.y + 10, { width });
    style(10, soft).text(text, { width });
  };
  note('Forma de pago', `${(quote.payment_terms ?? 'Por acordar').replace(/\.+$/, '')}. Importes en MXN.`);
  if (quote.notes) note('Notas', quote.notes);

  const { start, count } = doc.bufferedPageRange();
  for (let page = start; page < start + count; page += 1) {
    doc.switchToPage(page);
    doc.page.margins.bottom = 0; // or writing below the margin would add a page
    style(8, soft).text([company.phone && formatPhone(company.phone), company.footer ?? 'Gracias por su confianza'].filter(Boolean).join(' · '), margin, 740, { width, align: 'center', height: 20, ellipsis: true });
    doc.text(`Generado por ContruControl · Página ${page + 1} de ${count}`, margin, 762, { width, align: 'center', lineBreak: false });
  }
  doc.end();
  return done;
}

/** The same data with the characters that the font can draw. What it cannot draw would leave a hole that nobody notices. */
function readable(doc: PDFKit.PDFDocument, quote: PrintedQuote): PrintedQuote {
  const { font: drawn } = (doc.font('text') as unknown as { _font: { font: { hasGlyphForCodePoint: (code: number) => boolean } } })._font;
  const has = (text: string) => [...text].every((char) => char === '\n' || drawn.hasGlyphForCodePoint(char.codePointAt(0)!));
  const draw = (char: string) => [char, char.normalize('NFKC'), char === '⌀' ? 'Ø' : '?'].find(has)!;
  const clean = (text: string) => {
    const known = text.normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Cf}\ufe0f]/gu, (char) => (has(char) && !/\p{Cf}/u.test(char) ? char : ''));
    return [...known].map(draw).join('').trim() || (text && '?');
  };
  return JSON.parse(JSON.stringify(quote), (_, value) => (typeof value === 'string' ? clean(value) : value));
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
