import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import type { PrintedQuote } from '@/db/quotes';
import { drawCompany, drawFooters, ink, margin, readable, soft, startPdf, width } from '@/lib/server/pdf';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 1;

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
  const { doc, done, style, line, room } = startPdf(`${name} · ${saved.project_name}`, saved.company.name);
  const quote = readable(doc, saved);
  const { company } = quote;
  /** A number cut in two lines reads as another one: it gets smaller instead. */
  const whole = (text: string, size: number, room: number) => { while (size > 5 && doc.fontSize(size).widthOfString(text) > room) size -= 0.5; return doc; };

  const { top, end: companyEnd } = drawCompany(doc, company, logo);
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

  drawFooters(doc, company);
  doc.end();
  return done;
}
