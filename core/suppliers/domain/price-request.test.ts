import { expect, test } from 'vitest';
import { priceRequest } from './price-request';

test('the message asks for what the supplier sells', () => {
  const { message, url } = priceRequest({ contact_name: 'Juan Martínez', phone: '7715550133', categories: ['Cemento', 'Varilla'] });
  expect(message).toBe('Hola, Juan. ¿Me pasas tus precios de cemento y varilla de esta semana?');
  expect(url).toBe(`https://wa.me/527715550133?text=${encodeURIComponent(message)}`);
  expect(priceRequest({ contact_name: null, phone: null, categories: [] })).toEqual({ message: 'Hola. ¿Me pasas tus precios de esta semana?', url: expect.stringMatching(/^https:\/\/wa\.me\/\?text=Hola/) });
});
