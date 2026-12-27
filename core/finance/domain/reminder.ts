import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';

export type Owing = { description: string; folio: string | null; pending_cents: number; due_date: string; contact_name: string | null; phone: string | null };

/** The message and its WhatsApp address. Whoever collects reads it, changes it if they want, and sends it. Without a phone, WhatsApp asks to whom. */
export function reminderOf({ description, folio, pending_cents, due_date, contact_name, phone }: Owing, today: string) {
  const name = contact_name?.trim().split(/\s+/)[0];
  const what = folio ? `La estimación ${folio}` : `El pago de «${description}»`;
  const verb = due_date < today ? 'venció' : 'vence';
  const message = `Hola${name ? `, ${name}` : ''}. ${what} por ${formatMxn(BigInt(pending_cents))} ${verb} ${due_date === today ? 'hoy' : `el ${formatDay(due_date)}`}. ¿Nos confirmas la fecha de pago?`;
  return { message, url: `https://wa.me/${phone ? `52${phone}` : ''}?text=${encodeURIComponent(message)}` };
}
