import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { acceptedText, fill, isSignUpOpen, publicationOf, shortNotice, statusOf, TERMS_VERSION, titles, type Point } from './legal.ts';
import { privacy, terms } from './legal-texts.ts';

const now = new Date('2027-01-15T12:00:00Z');
const data = {
  LEGAL_NAME: 'Empresa Ficticia, S.A. de C.V.', LEGAL_RFC: 'EFI200101AB1', LEGAL_ADDRESS: 'Calle Falsa 1, Pachuca', LEGAL_EMAIL: 'legal@ejemplo.test', LEGAL_PHONE: '55 0000 0000',
  LEGAL_CITY: 'Pachuca', LEGAL_CONTACT: 'Atención a clientes', LEGAL_INVOICING: 'Timbrado Ficticio', LEGAL_DATE: '2027-01-15', APP_URL: 'https://app.test',
};
const all = (points: Point[], source: Record<string, string | undefined>) =>
  points.flatMap((point) => [point.text, ...(point.list ?? []), point.after ?? '']).map((text) => fill(text, publicationOf(source, now))).join('\n');

test('with every datum the texts are in force and complete, from the day they say', () => {
  expect(publicationOf(data, now)).toMatchObject({ isComplete: true, isInForce: true, version: '1', day: '2027-01-15' });
  for (const text of [all(terms, data), all(privacy, data)]) {
    expect(text).toContain('Empresa Ficticia, S.A. de C.V.');
    expect(text).not.toMatch(/\[|\]|Falta completar/);
  }
  expect(all(privacy, data)).toContain('Publicaremos los cambios en https://app.test/privacidad y');
  expect([terms.length, privacy.length]).toEqual([21, 11]);
});

test('one missing datum, a wrong date or a day to come leaves them as a draft', () => {
  for (const name of Object.keys(data).filter((one) => one !== 'APP_URL')) expect(publicationOf({ ...data, [name]: ' ' }, now), name).toMatchObject({ isComplete: false, isInForce: false, version: '1-borrador' });
  expect(publicationOf({ ...data, LEGAL_DATE: '15/01/2027' }, now).isInForce).toBe(false);
  expect(publicationOf({ ...data, LEGAL_DATE: '2027-01-16' }, now)).toMatchObject({ isComplete: true, isInForce: false, version: '1-borrador' });
  // The day starts in Mexico, not in Greenwich.
  expect(publicationOf(data, new Date('2027-01-15T05:59:00Z')).isInForce).toBe(false);
});

test('a draft leaves out what it does not know: no blanks and nothing invented', () => {
  const texts = all(terms, {}) + all(privacy, {});
  expect(texts).not.toMatch(/\[|\]|undefined/);
  expect(texts).toContain('Falta completar este punto antes de publicarlo.');
  expect(fill('Se aplican las leyes de México. Conocerán los tribunales de [CIUDAD].', publicationOf({}, now))).toBe('Se aplican las leyes de México. Falta completar este punto antes de publicarlo.');
});

test('the short notice says who uses the data and for what, and apart how to limit it', () => {
  expect(shortNotice(publicationOf(data, now))).toEqual({
    uses: 'Empresa Ficticia, S.A. de C.V., con domicilio en Calle Falsa 1, Pachuca, usará tu nombre, correo, teléfono, datos de tu empresa y datos de uso para crear y proteger tu cuenta, darte el servicio, cobrarte y facturarte. No pedimos datos sensibles.',
    limits: 'Puedes limitar el uso de tus datos o retirar tu permiso en legal@ejemplo.test.', link: 'https://app.test/privacidad',
  });
  const draft = shortNotice(publicationOf({}, now));
  expect(draft).toMatchObject({ limits: undefined, link: '/privacidad' });
  expect(draft.uses).toMatch(/^ContruControl usará tu nombre.*No pedimos datos sensibles\.$/);
});

test('in production nobody registers while the texts are a draft', () => {
  const production = { NODE_ENV: 'production' };
  expect(isSignUpOpen(production, now)).toBe(false);
  expect(isSignUpOpen({ ...production, ...data }, now)).toBe(true);
  expect(isSignUpOpen({ ...production, ...data, LEGAL_RFC: '' }, now)).toBe(false);
  // The laboratory has fictional data, and a computer of a developer is not production.
  expect(isSignUpOpen({ ...production, DEMO_DATA: 'yes' }, now)).toBe(true);
  expect(isSignUpOpen({ NODE_ENV: 'test' }, now)).toBe(true);
});

test('each text has the title and the heading of its annex', () => {
  const inForce = publicationOf(data, now);
  expect([titles.terms, statusOf(inForce, 'terms').heading]).toEqual(['Términos y condiciones de ContruControl', 'Versión 1, vigente desde el 15 ene 2027.']);
  expect([titles.privacy, statusOf(inForce, 'privacy').heading]).toEqual(['Aviso de privacidad de ContruControl', 'Última actualización: 15 ene 2027.']);
});

test('without the invoicing provider only it is missing from the list', () => {
  const text = all(privacy, { ...data, LEGAL_INVOICING: '' });
  expect(text).toContain('Sentry (registro de errores), Stripe (cobros) y el proveedor de facturación, que falta elegir.');
  expect(text).not.toMatch(/\[|Falta completar/);
});

test('a version is always the same words', () => {
  const pinned: Record<string, string> = { 1: '08efea2cfa907814b74588d28308406fa5b14a7d57d9451f4911dbbe271e87d2' };
  const words = createHash('sha256').update(JSON.stringify([titles, terms, privacy, shortNotice(publicationOf(data, now))])).digest('hex');
  expect(words, 'The legal words changed. If version ' + TERMS_VERSION + ' was already published, raise TERMS_VERSION in legal.ts and add its hash here; replace the hash only while nobody could accept it').toBe(pinned[TERMS_VERSION]);
});

test('the text that a person accepts has everything they could read, with its data', () => {
  const text = acceptedText(publicationOf(data, now));
  for (const part of [titles.terms, titles.privacy, 'vigente desde el 15 ene 2027', 'Calle Falsa 1, Pachuca', 'conforme al punto 19.', 'Nos autorizas a usar', 'Aviso completo: https://app.test/privacidad']) expect(text).toContain(part);
  for (const name of Object.keys(data)) expect(acceptedText(publicationOf({ ...data, [name]: name === 'LEGAL_DATE' ? '2027-01-14' : 'Otro' }, now)), name).not.toBe(text);
});
