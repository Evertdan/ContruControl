import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { drawCompany, drawFooters, ink, margin, readable, soft, startPdf, width, type Letterhead } from '@/lib/server/pdf';
import { holidays } from '../domain/attendance';
import { differenceName, type ReceiptDay, type ReceiptLine } from '../domain/receipt';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 1;

export type PrintedReceipt = {
  name: string; category: string; starts_on: string; ends_on: string; project_name: string | null; lines: ReceiptLine[]; days: Pick<ReceiptDay, 'date' | 'project_name' | 'day_fraction' | 'overtime_hours' | 'is_holiday'>[];
  gross_cents: number; deductions_cents: number; net_cents: number; /** The day at the company. */ signed_on: string | null; paid_on: string | null; is_cancelled: boolean; signature_key: string | null; company: Letterhead;
};

const money = (cents: number) => formatMxn(BigInt(cents));
const plural = (quantity: string, one: string, many: string) => `${quantity} ${quantity === '1' ? one : many}`;
const lineTexts: Record<Exclude<ReceiptLine['kind'], 'overtime_difference'>, (quantity: string, rate: string) => string> = {
  full: (n, rate) => `${plural(n, 'día', 'días')} × ${rate}`, half: (n, rate) => `${plural(n, 'medio día', 'medios días')} de ${rate}`, overtime: (n, rate) => `${plural(n, 'hora extra', 'horas extra')} × ${rate}`,
  holiday: (n, rate) => `${plural(n, 'festivo', 'festivos')} × ${rate}`, holiday_worked: (n, rate) => `${plural(n, 'festivo trabajado', 'festivos trabajados')}, el doble × ${rate}`,
  rest: () => 'Descanso semanal', overtime_double: (n, rate) => `${plural(n, 'hora extra', 'horas extra')} al doble × ${rate}`, overtime_triple: (n, rate) => `${plural(n, 'hora extra', 'horas extra')} al triple × ${rate}`,
};
const fractions = { '1': 'Día completo', '0.5': 'Medio día', '0': 'Falta' } as const;

export function drawReceipt(saved: PrintedReceipt, signature?: Buffer, logo?: Buffer): Promise<Uint8Array<ArrayBuffer>> {
  const span = `${formatDay(saved.starts_on)} al ${formatDay(saved.ends_on)}`;
  const { doc, done, style, line, room } = startPdf(`Recibo de ${saved.name} · ${span}`, saved.company.name);
  const receipt = readable(doc, saved);

  const { top, end } = drawCompany(doc, receipt.company, logo);
  const right = { width: 220, align: 'right' } as const;
  style(12, ink, 'bold').text(receipt.name, margin + width - 220, top, right);
  style(9, soft).text(receipt.category, right).text(receipt.project_name ?? 'Todas las obras', right);
  style(18, ink, 'bold').text(receipt.is_cancelled ? 'Recibo de pago cancelado' : 'Recibo de pago', margin, Math.max(end, doc.y) + 24, { width });
  style(10, soft).text(`Del ${span}`, { width }).moveDown(0.8);

  const row = (label: string, value: string, weight: 'text' | 'bold' = 'text', size = 10) => {
    room(size + 16);
    const y = doc.y + 7;
    style(size, ink, weight).text(label, margin, y, { width: width - 130 });
    doc.text(value, margin + width - 120, y, { width: 120, align: 'right' });
    doc.y = y + size + 9;
  };
  line(doc.y, receipt.company.color, 1.5);
  for (const one of receipt.lines) { row(one.kind === 'overtime_difference' ? differenceName(one) : lineTexts[one.kind](one.quantity, money(one.rate_cents)), money(one.amount_cents)); line(doc.y); }
  row('Ganado', money(receipt.gross_cents));
  row('Adelantos descontados', money(-receipt.deductions_cents));
  line(doc.y, receipt.company.color, 1.5);
  row('Recibe', money(receipt.net_cents), 'bold', 14);

  room(150);
  const y = doc.y + 16;
  // The drawing is transparent; whole, as the worker made it.
  if (signature) doc.image(signature, margin, y, { fit: [240, 80], align: 'center', valign: 'bottom' });
  doc.moveTo(margin, y + 84).lineTo(margin + 240, y + 84).lineWidth(0.75).strokeColor(ink).stroke();
  style(9.5, ink, 'bold').text(receipt.name, margin, y + 90, { width: 240, align: 'center' });
  style(9, soft).text(receipt.signed_on ? `Firmó el ${formatDay(receipt.signed_on)}` : 'Sin firma', { width: 240, align: 'center' });
  style(10, ink).text(receipt.paid_on ? `Pagado el ${formatDay(receipt.paid_on)}` : 'Pendiente de pago', margin + 270, y + 66, { width: width - 270 });
  style(9, soft).text('Comprobante interno. No sustituye el recibo fiscal CFDI de nómina.', margin + 270, y + 90, { width: width - 270 });
  doc.y = y + 124;

  if (receipt.days.length > 0) { room(60); style(11, ink, 'bold').text('Asistencias', margin, doc.y + 14, { width }).moveDown(0.3); }
  for (const { date, project_name, day_fraction, overtime_hours, is_holiday } of receipt.days) {
    style(9);
    const height = doc.heightOfString(project_name, { width: 220 }) + 3;
    room(height);
    const at = doc.y + 1.5;
    style(9).text(formatDay(date), margin, at, { width: 90 }).text(project_name, margin + 95, at, { width: 220 });
    doc.text([(is_holiday ? holidays : fractions)[day_fraction], Number(overtime_hours) > 0 && `${overtime_hours} h extra`].filter(Boolean).join(' · '), margin + width - 190, at, { width: 190, align: 'right' });
    doc.y = at + height - 1.5;
  }
  drawFooters(doc, receipt.company);
  doc.end();
  return done;
}
