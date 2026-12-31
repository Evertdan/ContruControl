import { formatDay } from '@/core/shared/dates';
import { taxLabel } from '@/core/shared/tax-kind';
import type { PrintedQuote } from '@/db/quotes';
import { drawCompany, drawFooters, drawTable, drawTotals, ink, margin, money, percent, readable, soft, startPdf, width } from '@/lib/server/pdf';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 2;


const columns = [
  { title: 'Concepto', x: 0, width: 196, align: 'left' },
  { title: 'Unidad', x: 206, width: 54, align: 'left' },
  { title: 'Cantidad', x: 262, width: 66, align: 'right' },
  { title: 'Precio unitario', x: 332, width: 88, align: 'right' },
  { title: 'Importe', x: 424, width: 92, align: 'right' },
] as const;

export function drawQuote(saved: PrintedQuote, logo?: Buffer): Promise<Uint8Array<ArrayBuffer>> {
  const name = saved.folio ?? 'Borrador';
  const pdf = startPdf(`${name} · ${saved.project_name}`, saved.company.name);
  const { doc, done, style, room } = pdf;
  const quote = readable(doc, saved);
  const { company } = quote;
  const { top, end: companyEnd } = drawCompany(doc, company, logo);
  const right = { width: 200, align: 'right' } as const;
  style(9, soft).text('Cotización', margin + width - 200, top, right);
  style(15, ink, 'bold').text(name, right);
  style(9, soft).text(`Emitida el ${formatDay(quote.issued_on)}`, right);
  doc.text(quote.expires_on ? `Válida hasta el ${formatDay(quote.expires_on)}` : `Válida por ${quote.validity_days} días desde que se comparta`, right);

  style(18, ink, 'bold').text(quote.project_name, margin, Math.max(companyEnd, doc.y) + 24, { width });
  if (quote.client_name) style(10, soft).text(`Preparada para ${quote.client_name}`, { width });
  doc.moveDown(1.2);

  drawTable(pdf, columns, company.color, quote.items.map((item) => [item.name, item.unit, item.quantity, money(item.unit_price_cents), money(item.total_cents)]));

  const totals: [string, number][] = [['Subtotal', quote.subtotal_cents], [taxLabel(quote), quote.tax_cents]];
  if (quote.rounding_cents !== 0) totals.unshift(['Ajuste por redondeo', quote.rounding_cents]);
  drawTotals(pdf, company.color, totals, quote.total_cents);

  const note = (title: string, text: string) => {
    room(48);
    style(10, ink, 'bold').text(title, margin, doc.y + 10, { width });
    style(10, soft).text(text, { width });
  };
  note('Forma de pago', `${(quote.payment_terms ?? 'Por acordar').replace(/\.+$/, '')}. Importes en MXN.`);
  if (Number(quote.advance_rate) > 0) note('Anticipo', `${percent(quote.advance_rate)} del total, al iniciar la obra.`);
  if (quote.notes) note('Notas', quote.notes);

  drawFooters(doc, company);
  doc.end();
  return done;
}
