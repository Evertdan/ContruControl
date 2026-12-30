/** The units that are whole words. A unit is free text: any other stays as it was written. */
const words = [
  ['bulto', 'bultos'], ['pieza', 'piezas'], ['saco', 'sacos'], ['rollo', 'rollos'], ['caja', 'cajas'], ['cubeta', 'cubetas'], ['bolsa', 'bolsas'], ['tramo', 'tramos'], ['viaje', 'viajes'], ['hoja', 'hojas'],
  ['galón', 'galones'], ['litro', 'litros'], ['metro', 'metros'], ['kilo', 'kilos'], ['tonelada', 'toneladas'], ['paquete', 'paquetes'], ['tambo', 'tambos'], ['millar', 'millares'], ['juego', 'juegos'], ['par', 'pares'], ['costal', 'costales'],
] as const;
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Each way of writing one of them, with its plural written the same way. The database reads it too. */
export const plurals: Readonly<Record<string, string>> = Object.fromEntries(words.flatMap(([one, many]) => [[one, many], [capital(one), capital(many)], [one.toUpperCase(), many.toUpperCase()]]));

/** A quantity with its unit: `28 bultos`, `1 bulto`, `3 m³`. */
export const measure = (quantity: string | number, unit: string): string =>
  `${quantity} ${Math.abs(Number(quantity)) !== 1 && Object.hasOwn(plurals, unit) ? plurals[unit] : unit}`;

/** What did not arrive, with the verb in its number: `falta 1 bulto`, `faltan 3 bultos`. */
export const lacking = (quantity: string | number, unit: string): string => `${Number(quantity) === 1 ? 'falta' : 'faltan'} ${measure(quantity, unit)}`;

/** What a meter says, with its thousands: `85,000 km`. */
export const meterOf = (value: string | number, { meter_unit }: { meter_unit: 'hours' | 'km' }): string => `${Number(value).toLocaleString('es-MX')} ${meter_unit === 'km' ? 'km' : 'h'}`;
