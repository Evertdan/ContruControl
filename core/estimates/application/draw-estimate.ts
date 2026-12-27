import { formatDay } from '@/core/shared/dates';
import type { PrintedEstimate } from '@/db/estimates';
import { drawCompany, drawFooters, drawTable, drawTotals, ink, margin, money, percent, readable, soft, startPdf, width } from '@/lib/server/pdf';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 1;

const columns = [
  { title: 'Concepto', x: 0, width: 190, align: 'left' },
  { title: 'Avance', x: 196, width: 58, align: 'right' },
  { title: 'Cantidad', x: 260, width: 80, align: 'right' },
  { title: 'Precio unitario', x: 344, width: 82, align: 'right' },
  { title: 'Importe', x: 430, width: 86, align: 'right' },
] as const;

export function drawEstimate(saved: PrintedEstimate, logo?: Buffer): Promise<Uint8Array<ArrayBuffer>> {
  const name = saved.folio ?? 'Borrador';
  const pdf = startPdf(`${name} · ${saved.project_name}`, saved.company.name);
  const { doc, done, style, room } = pdf;
  const estimate = readable(doc, saved);
  const { company } = estimate;

  const { top, end } = drawCompany(doc, company, logo);
  const right = { width: 200, align: 'right' } as const;
  style(9, soft).text('Estimación de avance', margin + width - 200, top, right);
  style(15, ink, 'bold').text(name, right);
  style(9, soft).text(`Emitida el ${formatDay(estimate.issue_date)}`, right).text(`Vence el ${formatDay(estimate.due_date)}`, right);
  style(18, ink, 'bold').text(estimate.project_name, margin, Math.max(end, doc.y) + 24, { width });
  style(10, soft).text(`Cliente: ${estimate.client_name}`, { width }).moveDown(1.2);

  drawTable(pdf, columns, company.color, estimate.items.map((item) => [item.name, percent(item.progress), `${item.quantity} ${item.unit}`, money(item.unit_price_cents), money(item.total_cents)]));
  const totals: [string, number][] = [['Subtotal', estimate.subtotal_cents]];
  if (estimate.rounding_cents !== 0) totals.unshift(['Ajuste por redondeo', estimate.rounding_cents]);
  if (estimate.amortization_cents !== 0) totals.push([`Anticipo ${percent(estimate.amortization_rate)}`, -estimate.amortization_cents]);
  drawTotals(pdf, company.color, [...totals, [`IVA ${percent(estimate.tax_rate)}`, estimate.tax_cents]], estimate.total_cents);
  if (estimate.notes) {
    room(48);
    style(10, ink, 'bold').text('Notas', margin, doc.y + 10, { width });
    style(10, soft).text(estimate.notes, { width });
  }

  room(130);
  const y = doc.y + 90;
  for (const [x, person, party] of [[margin, estimate.client_name, 'Cliente'], [margin + width - 230, company.name, 'Contratista']] as const) {
    doc.moveTo(x, y).lineTo(x + 230, y).lineWidth(0.75).strokeColor(ink).stroke();
    style(9.5, ink, 'bold').text(person, x, y + 6, { width: 230, height: 12, ellipsis: true, align: 'center' });
    style(9, soft).text(party, x, y + 20, { width: 230, align: 'center' });
  }
  drawFooters(doc, company);
  doc.end();
  return done;
}
