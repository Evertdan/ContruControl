import { extractText } from 'unpdf';
import { expect, test } from 'vitest';
import type { PrintedQuote } from '@/db/quotes';
import { drawQuote } from './draw-quote';

const quote: PrintedQuote = {
  folio: 'COT-2026-0025', issued_on: '2026-01-27', expires_on: '2026-02-26', validity_days: 30, project_name: 'Casa residencial García', client_name: 'Familia García',
  company: { name: 'Constructora López', rfc: 'CLO010101AB1', phone: '7715550100', address: 'Pachuca, Hidalgo', header: null, footer: null, color: '#F58220', logo_key: null },
  items: [
    { name: 'Cimentación', unit: 'm³', quantity: '25', unit_price_cents: 351_000, total_cents: 8_775_000 },
    { name: 'Muro de block', unit: 'm²', quantity: '240', unit_price_cents: 52_500, total_cents: 12_600_000 },
  ],
  rounding_cents: 0, subtotal_cents: 21_375_000, tax_kind: 'general', tax_rate: '0.16', tax_cents: 3_420_000, total_cents: 24_795_000, advance_rate: '0.5', payment_terms: '50 % de anticipo y 50 % al finalizar.', notes: 'No incluye permisos.',
};
const read = async (change: Partial<PrintedQuote> = {}) => {
  const { totalPages, text } = await extractText(await drawQuote({ ...quote, ...change }), { mergePages: false });
  return { totalPages, pages: text.map((page) => page.replace(/\s+/g, ' ')), text: text.join(' ').replace(/\s+/g, ' ') };
};

test('has the company, the client, the concepts, the tax and the terms', async () => {
  const { totalPages, text } = await read();
  expect(totalPages).toBe(1);
  for (const part of ['Constructora López', 'RFC: CLO010101AB1', '771 555 0100', 'Pachuca, Hidalgo', 'COT-2026-0025', 'Emitida el 27 ene 2026', 'Válida hasta el 26 feb 2026', 'Casa residencial García', 'Preparada para Familia García',
    'Cimentación m³ 25 $3,510.00 $87,750.00', 'Muro de block m² 240 $525.00 $126,000.00', 'Subtotal $213,750.00', 'IVA 16 % $34,200.00', 'Total $247,950.00', '50 % de anticipo y 50 % al finalizar. Importes en MXN.', 'Anticipo 50 % del total, al iniciar la obra.', 'No incluye permisos.', 'Gracias por su confianza', 'Página 1 de 1']) expect(text).toContain(part);
  expect(text).not.toContain('redondeo');
});

test('an exempt quote says so, which is not the same as 0 %', async () => {
  const { text } = await read({ tax_kind: 'exempt', tax_rate: '0', tax_cents: 0, subtotal_cents: 58_225_000, total_cents: 58_225_000 });
  for (const part of ['Subtotal $582,250.00', 'Exento de IVA', 'Total $582,250.00']) expect(text).toContain(part);
  expect(text).not.toContain('IVA 0 %');
  expect((await read({ tax_rate: '0', tax_cents: 0 })).text).toContain('IVA 0 %');
});

test('a draft without a folio says so, and shows the adjustment that makes the lines add up', async () => {
  const { text } = await read({ advance_rate: '0', folio: null, expires_on: null, rounding_cents: -5_000, subtotal_cents: 21_370_000 });
  for (const part of ['Borrador', 'Válida por 30 días', 'Ajuste por redondeo -$50.00', 'Subtotal $213,700.00']) expect(text).toContain(part);
  expect(text).not.toContain('Anticipo');
});

test('a long quote repeats the headings in each page and loses no line', async () => {
  const items = Array.from({ length: 90 }, (_, i) => ({ ...quote.items[0]!, name: i % 7 ? `Concepto número ${i} fin` : `Concepto número ${i} con una descripción larga que ocupa más de un renglón en la hoja fin` }));
  const { totalPages, pages, text } = await read({ items, notes: 'Nota larga. '.repeat(400) });
  expect(totalPages).toBeGreaterThan(3);
  items.forEach((_, i) => expect(text).toMatch(new RegExp(`Concepto número ${i} [^$]*fin`)));
  for (const [i, page] of pages.entries()) {
    expect(page).toContain(`Página ${i + 1} de ${totalPages}`);
    if (page.includes('Concepto número')) expect(page).toContain('Precio unitario');
  }
});

test('no character disappears without notice, and no number is cut in two lines', async () => {
  const items = [{ ...quote.items[0]!, name: 'Varilla ⌀ φ12 ≥ 3 → m₂ 🏠\tŁukasz\r\nﬁn 中', quantity: '99999999.9999', unit_price_cents: 9_999_999_999_999, total_cents: 271_440_000_000_000 }];
  const { text } = await read({ items, notes: '👷🏽‍♀️', client_name: null, subtotal_cents: 271_440_000_000_000, total_cents: 271_440_000_000_000 });
  for (const part of ['Varilla Ø φ12 ≥ 3 → m₂ Łukasz fin ?', ' 99999999.9999 $99,999,999,999.99 $2,714,400,000,000.00', 'Total $2,714,400,000,000.00', 'Notas ?']) expect(text).toContain(part);
  expect(text).not.toMatch(/\0|Preparada para/);
});
