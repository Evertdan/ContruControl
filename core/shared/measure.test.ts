import { describe, expect, it } from 'vitest';
import { lacking, measure, meterOf } from './measure';

describe('a quantity with its unit', () => {
  it.each([
    ['28', 'bulto', '28 bultos'], ['1', 'bulto', '1 bulto'], ['-1', 'bulto', '-1 bulto'], ['1.00', 'bulto', '1.00 bulto'], ['0', 'bulto', '0 bultos'], ['12.5', 'Galón', '12.5 Galones'],
    ['2', 'MILLAR', '2 MILLARES'], ['3', 'par', '3 pares'], ['4', 'costal', '4 costales'], ['5', 'tonelada', '5 toneladas'],
    ['3', 'm³', '3 m³'], ['3', 'pza', '3 pza'], ['3', 'kg', '3 kg'], ['3', 'bulto 50 kg', '3 bulto 50 kg'], ['3', 'bultos', '3 bultos'], ['3', 'constructor', '3 constructor'],
  ])('reads %s %s as «%s»', (quantity, unit, read) => expect(measure(quantity, unit)).toBe(read));

  it('takes a number too', () => expect([measure(1, 'caja'), measure(2, 'caja')]).toEqual(['1 caja', '2 cajas']));
});

it('says what is lacking with the verb in its number', () => expect([lacking('1', 'bulto'), lacking('3', 'bulto'), lacking('4.7', 'm³')]).toEqual(['falta 1 bulto', 'faltan 3 bultos', 'faltan 4.7 m³']));

describe('what a meter says', () => {
  it('separates the thousands and names what it counts', () => expect([meterOf('85000.00', { meter_unit: 'km' }), meterOf(2500.5, { meter_unit: 'hours' })]).toEqual(['85,000 km', '2,500.5 h']));
});
