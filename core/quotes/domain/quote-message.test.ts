import { expect, test } from 'vitest';
import { quoteMessage, quoteReminder } from './quote-message';

const quote = { folio: 'COT-2026-0025', project_name: 'Casa residencial', total_cents: 616_250_00, expires_on: '2026-02-26' };

test('the message greets, says the total with VAT and until when, and has the link', () => {
  const { text, whatsapp } = quoteMessage(quote, 'https://app.test/cotizacion/x', { contact_name: 'Juan García', phone: '7715550101' });
  expect(text).toBe('Hola, Juan. Te comparto la cotización COT-2026-0025 de Casa residencial: $616,250.00 con IVA. Es válida hasta el 26 feb 2026. https://app.test/cotizacion/x');
  expect(whatsapp).toBe(`https://wa.me/527715550101?text=${encodeURIComponent(text)}`);
});

test('without a contact it still can be sent', () => {
  const { text, whatsapp } = quoteMessage(quote, 'https://app.test/cotizacion/x');
  expect(text.startsWith('Hola. Te comparto')).toBe(true);
  expect(whatsapp.startsWith('https://wa.me/?text=')).toBe(true);
});

test('the reminder asks and says until when it is valid', () => {
  expect(quoteReminder(quote, 'Juan García')).toBe('Hola, Juan. ¿Pudiste revisar la cotización COT-2026-0025? Es válida hasta el 26 feb 2026.');
});

test('an exempt quote does not say that its price has VAT', () => {
  expect(quoteMessage({ ...quote, tax_kind: 'exempt' }, 'https://app.test/cotizacion/x').text).toContain('$616,250.00, exento de IVA.');
});
