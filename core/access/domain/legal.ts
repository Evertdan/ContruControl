import { formatDay, isDay, todayIn } from '@/core/shared/dates';
import { privacy, terms } from './legal-texts.ts';

/** Of the terms and of the privacy notice. It changes when their words change. */
export const TERMS_VERSION = '1';

/** What the texts have in brackets, and the variable that has it. Without all of them the texts are a draft. */
const variables = {
  'NOMBRE O RAZÓN SOCIAL': 'LEGAL_NAME', RFC: 'LEGAL_RFC', DOMICILIO: 'LEGAL_ADDRESS', CORREO: 'LEGAL_EMAIL', TELÉFONO: 'LEGAL_PHONE',
  CIUDAD: 'LEGAL_CITY', 'PUESTO O ÁREA': 'LEGAL_CONTACT', 'PROVEEDOR DE FACTURACIÓN': 'LEGAL_INVOICING', FECHA: 'LEGAL_DATE',
} as const;

export type Point = { title: string; text: string; list?: string[]; after?: string };
type Source = Record<string, string | undefined>;
export type Publication = { values: Record<string, string>; isComplete: boolean; isInForce: boolean; /** The day that they start. */ day?: string; /** What the acceptance keeps: accepting a draft is never accepting what comes after. */ version: string };

export function publicationOf(source: Source, now: Date): Publication {
  const values: Record<string, string> = {};
  for (const [name, variable] of Object.entries(variables)) if (source[variable]?.trim()) values[name] = source[variable].trim();
  const day = values.FECHA && isDay(values.FECHA) ? values.FECHA : undefined;
  const isComplete = day !== undefined && Object.keys(variables).every((name) => values[name]);
  const isInForce = isComplete && day <= todayIn('America/Mexico_City', now);
  return { values: { ...values, ENLACE: `${source.APP_URL ?? ''}/privacidad` }, isComplete, isInForce, day, version: isInForce ? TERMS_VERSION : `${TERMS_VERSION}-borrador` };
}

/** What a draft says instead of leaving out the whole list where it goes. */
const pending: Record<string, string> = { 'PROVEEDOR DE FACTURACIÓN': 'el proveedor de facturación, que falta elegir' };

/** A sentence that needs something unknown is left out, and the text says so: it never shows a blank nor an invented datum. */
export function fill(text: string, publication: Publication): string {
  const values: Record<string, string> = { ...pending, ...publication.values };
  const sentences = text.split(/(?<=\.) (?=[\p{Lu}[])/u);
  const known = sentences.filter((one) => [...one.matchAll(/\[(.+?)\]/g)].every(([, name]) => values[name!]));
  const filled = known.map((one) => one.replace(/\[(.+?)\]/g, (_, name: string) => values[name]!).replace(/\.\.$/, '.')); // a name may already end with a period
  return [...filled, ...(known.length < sentences.length ? ['Falta completar este punto antes de publicarlo.'] : [])].join(' ');
}

export const titles = { terms: 'Términos y condiciones de ContruControl', privacy: 'Aviso de privacidad de ContruControl' };

/** The heading of each annex, and why it is not in force. */
export function statusOf({ isInForce, isComplete, day }: Publication, text: keyof typeof titles): { heading: string; warning?: string } {
  if (isInForce) return { heading: text === 'terms' ? `Versión ${TERMS_VERSION}, vigente desde el ${formatDay(day!)}.` : `Última actualización: ${formatDay(day!)}.` };
  return { heading: `Versión ${TERMS_VERSION}, en borrador.`, warning: `Es un borrador y no está vigente. ${isComplete ? `Entra en vigor el ${formatDay(day!)}.` : 'Faltan los datos de quien presta el servicio y la fecha en que empieza.'}` };
}

export type ShortNotice = { uses: string; limits?: string; link: string };
/** What a person reads before giving their data. The box of the promotions goes between `uses` and `limits`. */
export function shortNotice({ values }: Publication): ShortNotice {
  const { 'NOMBRE O RAZÓN SOCIAL': name, DOMICILIO: address, CORREO: email, ENLACE: link } = values;
  const who = name && address ? `${name}, con domicilio en ${address}, usará` : 'ContruControl usará';
  return {
    uses: `${who} tu nombre, correo, teléfono, datos de tu empresa y datos de uso para crear y proteger tu cuenta, darte el servicio, cobrarte y facturarte. No pedimos datos sensibles.`,
    limits: email && `Puedes limitar el uso de tus datos o retirar tu permiso en ${email}.`, link: link!,
  };
}

/** Everything that a person could read before accepting, with its data. The acceptance keeps its hash: changing this order or its separators changes the hash of the same words. */
export function acceptedText(publication: Publication): string {
  const { uses, limits, link } = shortNotice(publication);
  const whole = (text: keyof typeof titles, points: Point[]) => [titles[text], statusOf(publication, text).heading, ...points.flatMap(({ title, text: first, list = [], after = '' }, at) => [`${at + 1}. ${title}`, ...[first, ...list, after].filter(Boolean).map((one) => fill(one, publication))])];
  return [...whole('terms', terms), ...whole('privacy', privacy), uses, limits ?? '', `Aviso completo: ${link}`].join('\n');
}

export const closedSignUp = 'Todavía no abrimos el registro: falta publicar los términos y el aviso de privacidad.';
/** In production nobody accepts a draft. DEMO_DATA only exists where the data is fictional, as in the laboratory. */
export const isSignUpOpen = (source: Source, now: Date): boolean => source.NODE_ENV !== 'production' || source.DEMO_DATA === 'yes' || publicationOf(source, now).isInForce;
