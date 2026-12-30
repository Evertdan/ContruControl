import { parseRfc } from './contact.ts';

type Owner = 'company' | 'person';
export type TaxRegime = { key: string; name: string; for: Owner | 'both'; /** One that few have goes under «Otro». */ isOther?: true };
/** The regimes of the SAT that a builder may have, with their key. 623 is not here because it ends on January 1, 2027. */
const regimes: TaxRegime[] = [
  { key: '601', name: 'General de Ley Personas Morales', for: 'company' },
  { key: '612', name: 'Personas Físicas con Actividades Empresariales y Profesionales', for: 'person' },
  { key: '626', name: 'Régimen Simplificado de Confianza', for: 'both' },
  { key: '620', name: 'Sociedades Cooperativas de Producción que optan por diferir sus ingresos', for: 'company', isOther: true },
  { key: '621', name: 'Incorporación Fiscal', for: 'person', isOther: true },
];

/** The RFC of a company has 12 letters and numbers, and that of a person, 13. */
const ownerOf = (rfc: string | null): Owner | undefined => {
  const valid = parseRfc(rfc ?? '');
  if (!valid) return undefined;
  return valid.length === 12 ? 'company' : 'person';
};
const isFor = (regime: TaxRegime, owner: Owner | undefined) => !owner || regime.for === 'both' || regime.for === owner;

/** The ones that the owner of this RFC may have, or all of them while it is not known. */
export const regimesFor = (rfc: string | null): TaxRegime[] => regimes.filter((one) => isFor(one, ownerOf(rfc)));

/** What is wrong with a regime for this RFC, or nothing. */
export function checkRegime(key: string, rfc: string | null): string | undefined {
  const regime = regimes.find((one) => one.key === key);
  if (!regime) return 'Elige un régimen de la lista.';
  const owner = ownerOf(rfc);
  if (isFor(regime, owner)) return undefined;
  return `Ese régimen no es para una ${owner === 'company' ? 'empresa' : 'persona física'}. Revisa el RFC o elige otro.`;
}
