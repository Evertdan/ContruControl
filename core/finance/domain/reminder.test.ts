import { expect, test } from 'vitest';
import { reminderOf } from './reminder';

const owing = { description: 'Estimación EST-2026-002 de Bodega Norte', folio: 'EST-2026-002', pending_cents: 85_000_00, due_date: '2026-01-20', contact_name: 'Ana Ruiz', phone: '7715550100' };

test('says what is owed, how much and since when, ready for WhatsApp', () => {
  const { message, url } = reminderOf(owing, '2026-01-27');
  expect(message).toBe('Hola, Ana. La estimación EST-2026-002 por $85,000.00 venció el 20 ene 2026. ¿Nos confirmas la fecha de pago?');
  expect(url).toBe(`https://wa.me/527715550100?text=${encodeURIComponent(message)}`);
});

test('what is not late yet is due, and without a client it greets nobody', () => {
  const other = { ...owing, folio: null, description: 'Renta & flete', contact_name: null, phone: null };
  expect(reminderOf(other, '2026-01-19').message).toBe('Hola. El pago de «Renta & flete» por $85,000.00 vence el 20 ene 2026. ¿Nos confirmas la fecha de pago?');
  expect(reminderOf(other, '2026-01-20').message).toContain('vence hoy.');
  expect(reminderOf(other, '2026-01-20').url).toMatch(/^https:\/\/wa\.me\/\?text=[^&]+$/);
});
