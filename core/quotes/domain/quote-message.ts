import { formatDay } from '../../shared/dates.ts';
import { formatMxn } from '../../shared/money.ts';

type Shared = { folio: string | null; project_name: string; total_cents: number; expires_on: string | null };
type Contact = { contact_name?: string | null; phone?: string | null };

/** What the client reads, and WhatsApp with it already written. Without a phone, WhatsApp asks for whom it is. */
export function quoteMessage({ folio, project_name, total_cents, expires_on }: Shared, url: string, { contact_name, phone }: Contact = {}) {
  const until = expires_on ? ` Es válida hasta el ${formatDay(expires_on)}.` : '';
  const text = `Hola${contact_name ? `, ${contact_name.split(' ')[0]}` : ''}. Te comparto la cotización ${folio} de ${project_name}: ${formatMxn(BigInt(total_cents))} con IVA.${until} ${url}`;
  return { text, whatsapp: `https://wa.me/${phone ? `52${phone}` : ''}?text=${encodeURIComponent(text)}` };
}
