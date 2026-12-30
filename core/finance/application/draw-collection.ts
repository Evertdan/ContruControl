import { formatDay } from '@/core/shared/dates';
import type { PrintedPayment } from '@/db/receivables';
import { drawCompany, drawFooters, drawTable, ink, margin, money, readable, soft, startPdf, width } from '@/lib/server/pdf';
import { paymentMethods, type PaymentMethod } from '../domain/expense';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 1;

const columns = [
  { title: 'Concepto', x: 0, width: 400, align: 'left' },
  { title: 'Importe', x: 410, width: 106, align: 'right' },
] as const;

/** What the company says that it received. It is not an invoice, and it says so. */
export function drawCollection(saved: PrintedPayment, logo?: Buffer): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = startPdf(`Recibo de pago ${saved.folio}`, saved.company.name);
  const { doc, done, style } = pdf;
  const payment = readable(doc, saved);
  const { company } = payment;

  const { top, end } = drawCompany(doc, company, logo);
  const right = { width: 200, align: 'right' } as const;
  style(15, ink, 'bold').text(payment.folio, margin + width - 200, top, right);
  style(9, soft).text(formatDay(payment.paid_on), right);
  style(18, ink, 'bold').text(payment.is_cancelled ? 'Recibo de pago cancelado' : 'Recibo de pago', margin, Math.max(end, doc.y) + 24, { width }).moveDown(0.8);

  drawTable(pdf, columns, company.color, [
    [payment.description, money(payment.amount_cents + payment.withheld_cents)],
    ...(payment.withheld_cents > 0 ? [['ISR retenido', money(0 - payment.withheld_cents)]] : []),
  ]);
  const method = paymentMethods[payment.payment_method as PaymentMethod].toLowerCase();
  style(10, ink).text(`Recibimos de ${payment.debtor_name}, por ${method}.`, margin, doc.y + 14, { width });
  style(9, soft).text('Comprobante interno. No sustituye la factura CFDI.', { width }).moveDown(1);
  style(15, ink, 'bold').text(`Recibido ${money(payment.amount_cents)}`, { width, align: 'right' });
  drawFooters(doc, company);
  doc.end();
  return done;
}
