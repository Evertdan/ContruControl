import { extractText } from 'unpdf';
import { expect, test } from 'vitest';
import type { PrintedPayment } from '@/db/receivables';
import { drawCollection } from './draw-collection';

const payment: PrintedPayment = {
  receivable_id: 'a', folio: 'EST-2026-003', description: 'Estimación EST-2026-003 de Casa García', debtor_name: 'Familia García', paid_on: '2026-01-27', amount_cents: 30_044_00, withheld_cents: 0, payment_method: 'transfer', is_cancelled: false,
  company: { name: 'Constructora López', rfc: null, phone: '7715550100', address: null, header: null, footer: null, color: '#F58220', logo_key: null },
};
const read = async (change: Partial<PrintedPayment> = {}) => {
  const { totalPages, text } = await extractText(await drawCollection({ ...payment, ...change }), { mergePages: true });
  return { totalPages, text: text.replace(/\s+/g, ' ') };
};

test('says who paid, how much and how, and that it is no invoice', async () => {
  const { totalPages, text } = await read();
  expect(totalPages).toBe(1);
  for (const part of ['Constructora López', 'EST-2026-003 27 ene 2026', 'Recibo de pago', 'Estimación EST-2026-003 de Casa García $30,044.00', 'Recibimos de Familia García, por transferencia.', 'Comprobante interno. No sustituye la factura CFDI.', 'Recibido $30,044.00']) expect(text).toContain(part);
  expect(text).not.toMatch(/cancelado|ISR/);
});

test('what was withheld is told apart from what was received', async () => {
  const { text } = await read({ amount_cents: 11_475_00, withheld_cents: 125_00 });
  for (const part of ['de Casa García $11,600.00', 'ISR retenido -$125.00', 'Recibido $11,475.00']) expect(text).toContain(part);
});

test('the one of a cancelled payment says it', async () => {
  expect((await read({ is_cancelled: true })).text).toContain('Recibo de pago cancelado');
});

test('a long concept fits', async () => {
  const { text } = await read({ description: 'Ampliación de la nave industrial '.repeat(12) + 'fin' });
  expect(text).toContain('fin');
});
