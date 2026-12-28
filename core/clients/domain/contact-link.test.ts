import { expect, test } from 'vitest';
import { callLink, greeting, mailLink, whatsAppLink } from './contact-link.ts';

test('each link opens with the client and what was written', () => {
  expect(callLink('7715550101')).toBe('tel:+527715550101');
  expect(new URL(whatsAppLink('7715550101', '¿Le parece a las 5? 50 % & listo #1')).searchParams.get('text')).toBe('¿Le parece a las 5? 50 % & listo #1');
  expect(mailLink('juan@correo.mx?bcc=otro@correo.mx')).not.toContain('?');
  expect(greeting(' Juan García')).toBe('Hola, Juan. ');
});
