import sharp from 'sharp';
import { extractImages, extractText } from 'unpdf';
import { expect, test } from 'vitest';
import { drawReceipt, type PrintedReceipt } from './draw-receipt';

const receipt: PrintedReceipt = {
  name: 'José Martínez', category: 'Oficial albañil', starts_on: '2026-01-13', ends_on: '2026-01-27', project_name: 'Casa García', gross_cents: 530_000, deductions_cents: 50_000, net_cents: 480_000,
  lines: [{ kind: 'full', quantity: '12', rate_cents: 40_000, amount_cents: 480_000 }, { kind: 'half', quantity: '1', rate_cents: 40_000, amount_cents: 20_000 }, { kind: 'overtime', quantity: '6', rate_cents: 5_000, amount_cents: 30_000 }],
  days: [{ date: '2026-01-13', project_name: 'Casa García', day_fraction: '1', overtime_hours: '2' }, { date: '2026-01-14', project_name: 'Casa García', day_fraction: '0.5', overtime_hours: '0' }, { date: '2026-01-15', project_name: 'Casa García', day_fraction: '0', overtime_hours: '0' }],
  signed_on: '2026-01-27', paid_on: '2026-01-28', is_cancelled: false, signature_key: null, company: { name: 'Constructora López', rfc: null, phone: '7715550100', address: null, header: null, footer: null, color: '#F58220', logo_key: null },
};
const read = async (change: Partial<PrintedReceipt> = {}, signature?: Buffer) => {
  const bytes = await drawReceipt({ ...receipt, ...change }, signature);
  const { totalPages, text } = await extractText(bytes.slice(), { mergePages: false });
  return { bytes, totalPages, text: text.join(' ').replace(/\s+/g, ' ') };
};

test('has the calculation, the advances, the signature and the days, and says that it is no CFDI', async () => {
  const signature = await sharp({ create: { width: 300, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
  const { bytes, totalPages, text } = await read({}, signature);
  expect(totalPages).toBe(1);
  for (const part of ['Constructora López', 'José Martínez Oficial albañil Casa García', 'Recibo de pago Del 13 ene 2026 al 27 ene 2026', '12 días × $400.00 $4,800.00', '1 medio día de $400.00 $200.00', '6 horas extra × $50.00 $300.00', 'Ganado $5,300.00', 'Adelantos descontados -$500.00', 'Recibe $4,800.00',
    'Firmó el 27 ene 2026', 'Pagado el 28 ene 2026', 'Antes de impuestos y cuotas. No sustituye la nómina timbrada (CFDI)', '13 ene 2026 Casa García Día completo · 2 h extra', '14 ene 2026 Casa García Medio día', '15 ene 2026 Casa García Falta']) expect(text).toContain(part);
  expect(await extractImages(bytes.slice(), 1)).toHaveLength(1);
});

test('says when it is not signed, not paid, of every project or cancelled', async () => {
  const { text } = await read({ signed_on: null, paid_on: null, project_name: null, is_cancelled: true, days: [], lines: [] });
  for (const part of ['Sin firma', 'Pendiente de pago', 'Todas las obras', 'Recibo de pago cancelado']) expect(text).toContain(part);
  expect(text).not.toContain('Asistencias');
});

test('names each thing that is paid by law', async () => {
  const line = (kind: PrintedReceipt['lines'][number]['kind'], quantity: string, rate_cents: number, amount_cents: number) => ({ kind, quantity, rate_cents, amount_cents });
  const { text } = await read({ lines: [line('rest', '1', 480_00, 480_00), line('overtime_double', '9', 120_00, 1_080_00), line('overtime_triple', '1', 180_00, 180_00), { ...line('overtime_difference', '1', 60_00, 60_00), date: '2027-01-05' }, { ...line('overtime_difference', '1', 70_00, 70_00), date: '2027-01-06', is_other_project: true }] });
  const holiday = await read({ lines: [line('holiday', '1', 480_00, 480_00), line('holiday_worked', '1', 960_00, 960_00)], days: [{ date: '2027-01-01', project_name: 'Casa García', day_fraction: '0', overtime_hours: '0', is_holiday: true }] });
  for (const part of ['1 festivo × $480.00 $480.00', '1 festivo trabajado, el doble × $960.00 $960.00', '1 ene 2027 Casa García Festivo']) expect(holiday.text).toContain(part);
  const half = await read({ lines: [line('holiday_worked', '0.5', 960_00, 480_00)] });
  expect(half.text).toContain('Medio día festivo trabajado, el doble × $960.00 $480.00');
  for (const part of ['Descanso semanal $480.00', '9 horas extra al doble × $120.00 $1,080.00', '1 hora extra al triple × $180.00 $180.00', 'Diferencia del 5 ene 2027 $60.00', 'Diferencia del 6 ene 2027, otra obra $70.00']) expect(text).toContain(part);
});

test('two weeks fit in one page', async () => {
  expect((await read({ days: Array.from({ length: 14 }, () => receipt.days[0]!) })).totalPages).toBe(1);
});

test('a month with long names fits in as many pages as it needs', async () => {
  const days = Array.from({ length: 62 }, (_, i) => ({ date: '2026-01-13', project_name: `${i} ${'Ampliación de la nave industrial '.repeat(3)}fin`, day_fraction: '0.5' as const, overtime_hours: '0' }));
  const { totalPages, text } = await read({ days });
  expect(totalPages).toBeGreaterThan(1);
  for (const { project_name } of days) expect(text).toContain(project_name);
});
