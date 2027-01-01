import { expect, test } from 'vitest';
import { missingFromCopy } from './copy-content';

test('while the app does not put its PDFs in the copy, the list says so and keeps the erasing off', () => {
  // Take one out only in the change that adds it to the copy. With the list empty, ERASE_CLOSED_ACCOUNTS can work.
  expect(missingFromCopy).toEqual(['cotizaciones', 'estimaciones', 'recibos de pago', 'bitácoras', 'pedidos', 'recibos de cobro', 'reportes']);
});
