import { formatDay } from '@/core/shared/dates';

type Asked = { folio: string; supplier: { contact_name: string | null; phone: string | null; email: string | null }; place_name: string; required_date: string | null };
/** What the supplier reads with the PDF, and the addresses that open it ready to send. The person reads it first. */
export function orderMessage({ folio, supplier: { contact_name, phone, email }, place_name, required_date }: Asked) {
  const name = contact_name?.trim().split(/\s+/)[0];
  const message = `Hola${name ? `, ${name}` : ''}. Te comparto el pedido ${folio} para entregar en ${place_name}${required_date ? ` el ${formatDay(required_date)}` : ''}. ¿Me confirmas que lo recibiste?`;
  return {
    message,
    whatsapp: `https://wa.me/${phone ? `52${phone}` : ''}?text=${encodeURIComponent(message)}`,
    email: `mailto:${email ? encodeURIComponent(email) : ''}?subject=${encodeURIComponent(`Pedido ${folio}`)}&body=${encodeURIComponent(message)}`,
  };
}
