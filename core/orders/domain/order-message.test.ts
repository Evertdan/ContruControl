import { expect, test } from 'vitest';
import { orderMessage } from './order-message.ts';

const order = { folio: 'PED-2026-0045', supplier: { contact_name: 'Luis Pérez', phone: '7715550133', email: 'ventas@ejemplo.mx' }, place_name: 'Casa García', required_date: '2026-01-30' };

test('the message says which order, where and when, and opens ready to send', () => {
  const { message, whatsapp, email } = orderMessage(order);
  expect(message).toBe('Hola, Luis. Te comparto el pedido PED-2026-0045 para entregar en Casa García el 30 ene 2026. ¿Me confirmas que lo recibiste?');
  expect(whatsapp).toBe(`https://wa.me/527715550133?text=${encodeURIComponent(message)}`);
  expect(email).toBe(`mailto:ventas%40ejemplo.mx?subject=Pedido%20PED-2026-0045&body=${encodeURIComponent(message)}`);
});

test('without a contact the person chooses who gets it', () => {
  const { message, whatsapp, email } = orderMessage({ ...order, supplier: { contact_name: null, phone: null, email: null }, required_date: null });
  expect(message).toBe('Hola. Te comparto el pedido PED-2026-0045 para entregar en Casa García. ¿Me confirmas que lo recibiste?');
  expect([whatsapp.startsWith('https://wa.me/?text='), email.startsWith('mailto:?subject=')]).toEqual([true, true]);
});
