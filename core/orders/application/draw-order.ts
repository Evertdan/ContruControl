import { formatDay } from '@/core/shared/dates';
import { measure } from '@/core/shared/measure';
import type { PrintedOrder } from '@/db/orders';
import { drawCompany, drawFooters, drawTable, drawTotals, ink, margin, money, percent, readable, soft, startPdf, width } from '@/lib/server/pdf';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 1;
const columns = [
  { title: 'Material', x: 0, width: 236, align: 'left' },
  { title: 'Cantidad', x: 242, width: 98, align: 'right' },
  { title: 'Precio unitario', x: 344, width: 82, align: 'right' },
  { title: 'Importe', x: 430, width: 86, align: 'right' },
] as const;

export function drawOrder(saved: PrintedOrder, logo?: Buffer): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = startPdf(`${saved.folio} · ${saved.supplier}`, saved.company.name);
  const { doc, done, style, room } = pdf;
  const order = readable(doc, saved);
  const { top, end } = drawCompany(doc, order.company, logo);
  const right = { width: 200, align: 'right' } as const;
  style(9, soft).text('Orden de compra', margin + width - 200, top, right);
  style(15, ink, 'bold').text(order.folio, right);
  if (order.approved_on) style(9, soft).text(`Autorizada el ${formatDay(order.approved_on)}`, right);
  if (order.required_date) style(9, soft).text(`Entrega: ${formatDay(order.required_date)}`, right);
  style(18, ink, 'bold').text(order.supplier, margin, Math.max(end, doc.y) + 24, { width });
  if (order.contact_name) style(10, soft).text(`Atención: ${order.contact_name}`, { width });
  style(10, soft).text(`Entregar en: ${[order.place_name, order.address].filter(Boolean).join(', ')}`, { width }).moveDown(1.2);
  drawTable(pdf, columns, order.company.color, order.items.map((item) => [item.product_name, measure(item.quantity, item.unit), money(item.unit_price_cents), money(item.total_cents)]));
  drawTotals(pdf, order.company.color, [['Subtotal', order.subtotal_cents], [`IVA ${percent(order.tax_rate)}`, order.tax_cents]], order.total_cents);
  if (order.notes) {
    room(48);
    style(10, ink, 'bold').text('Notas', margin, doc.y + 10, { width });
    style(10, soft).text(order.notes, { width });
  }
  drawFooters(doc, order.company);
  doc.end();
  return done;
}
