/** The message that asks a supplier for prices, and its WhatsApp address. The person reads it, changes it if they want, and sends it. */
export function priceRequest({ contact_name, phone, categories }: { contact_name: string | null; phone: string | null; categories: string[] }) {
  const name = contact_name?.trim().split(/\s+/)[0];
  const what = categories.length ? ` de ${new Intl.ListFormat('es-MX').format(categories.slice(0, 3).map((one) => one.toLocaleLowerCase('es-MX')))}` : '';
  const message = `Hola${name ? `, ${name}` : ''}. ¿Me pasas tus precios${what} de esta semana?`;
  return { message, url: `https://wa.me/${phone ? `52${phone}` : ''}?text=${encodeURIComponent(message)}` };
}
