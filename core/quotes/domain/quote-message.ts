import { formatDay } from '../../shared/dates.ts';
import { formatMxn } from '../../shared/money.ts';
import { type TaxKind, withTax } from '../../shared/tax-kind.ts';

type Shared = { folio: string | null; project_name: string; total_cents: number; tax_kind?: TaxKind; expires_on: string | null };
type Contact = { contact_name?: string | null; phone?: string | null };

/** Without a phone, WhatsApp asks for whom it is. */
export const whatsApp = (text: string, phone?: string | null) => `https://wa.me/${phone ? `52${phone}` : ''}?text=${encodeURIComponent(text)}`;
const greeting = (contact?: string | null) => `Hola${contact ? `, ${contact.trim().split(/\s+/)[0]}` : ''}.`;

/** To ask again about a quote that has no answer. */
export const quoteReminder = ({ folio, expires_on }: Pick<Shared, 'folio' | 'expires_on'>, contact?: string | null) =>
  `${greeting(contact)} ¿Pudiste revisar la cotización ${folio}?${expires_on ? ` Es válida hasta el ${formatDay(expires_on)}.` : ''}`;

/** What the client reads, and WhatsApp with it already written. */
export function quoteMessage({ folio, project_name, total_cents, tax_kind, expires_on }: Shared, url: string, { contact_name, phone }: Contact = {}) {
  const until = expires_on ? ` Es válida hasta el ${formatDay(expires_on)}.` : '';
  const text = `${greeting(contact_name)} Te comparto la cotización ${folio} de ${project_name}: ${formatMxn(BigInt(total_cents))}${withTax(tax_kind)}.${until} ${url}`;
  return { text, whatsapp: whatsApp(text, phone) };
}
