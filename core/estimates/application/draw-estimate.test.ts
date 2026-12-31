import { extractText } from 'unpdf';
import { expect, test } from 'vitest';
import type { PrintedEstimate } from '@/db/estimates';
import { drawEstimate } from './draw-estimate';

const estimate: PrintedEstimate = {
  folio: 'EST-2026-003', timezone: 'America/Mexico_City', project_name: 'Casa García', client_name: 'Juan García', issue_date: '2026-01-22', due_date: '2026-01-29', notes: 'Avance de enero.',
  items: [{ name: 'Cimentación', unit: 'lote', quantity: '1', progress: '1.0000', unit_price_cents: 25_000_00, total_cents: 25_000_00 }, { name: 'Muros planta baja', unit: 'm²', quantity: '96', progress: '0.8000', unit_price_cents: 125_00, total_cents: 12_000_00 }],
  rounding_cents: 0, subtotal_cents: 37_000_00, amortization_rate: '0.3', amortization_cents: 11_100_00, tax_rate: '0.16', tax_cents: 4_144_00, total_cents: 30_044_00,
  company: { name: 'Constructora López', rfc: null, phone: '7715550100', address: null, header: null, footer: null, color: '#F58220', logo_key: null },
};
const read = async (change: Partial<PrintedEstimate> = {}) => {
  const { totalPages, text } = await extractText(await drawEstimate({ ...estimate, ...change }), { mergePages: false });
  return { totalPages, text: text.join(' ').replace(/\s+/g, ' ') };
};

test('has the progress, the advance that it returns, the tax and who signs', async () => {
  const { totalPages, text } = await read();
  expect(totalPages).toBe(1);
  for (const part of ['EST-2026-003 Emitida el 22 ene 2026 Vence el 29 ene 2026', 'Casa García Cliente: Juan García', 'Cimentación 100 % 1 lote $25,000.00 $25,000.00', 'Muros planta baja 80 % 96 m² $125.00 $12,000.00',
    'Subtotal $37,000.00 Anticipo 30 % -$11,100.00 IVA 16 % $4,144.00 Total $30,044.00', 'Avance de enero.', 'Juan García Cliente', 'Constructora López Contratista']) expect(text).toContain(part);
});

test('a draft without an advance says only what applies, and a long one loses no concept', async () => {
  const items = Array.from({ length: 70 }, (_, i) => ({ ...estimate.items[0]!, name: `Concepto ${i} fin` }));
  const { totalPages, text } = await read({ folio: null, amortization_cents: 0, rounding_cents: 7, notes: null, items });
  expect(totalPages).toBeGreaterThan(1);
  for (const { name } of items) expect(text).toContain(name);
  for (const part of ['Borrador', 'Ajuste por redondeo $0.07']) expect(text).toContain(part);
  expect(text).not.toMatch(/Anticipo|Notas/);
});

test('an exempt one says it, a rate of 0 % is not exempt, and the last one does not say a rate that is not its own', async () => {
  const free = { tax_rate: '0', tax_cents: 0, total_cents: 25_900_00 };
  const { text } = await read({ ...free, tax_kind: 'exempt' });
  expect(text).toContain('Anticipo 30 % -$11,100.00 Exento de IVA $0.00 Total $25,900.00');
  expect(text).not.toMatch(/IVA 0|con IVA/);
  expect((await read({ ...free, tax_kind: 'general' })).text).toContain('IVA 0 % $0.00');
  expect((await read({ amortization_cents: 20_000_00 })).text).toContain('Anticipo pendiente -$20,000.00');
});
