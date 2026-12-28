/** The saved phone has its 10 digits; 52 is Mexico. */
export const callLink = (phone: string) => `tel:+52${phone}`;
export const whatsAppLink = (phone: string, message: string) => `https://wa.me/52${phone}?text=${encodeURIComponent(message)}`;
export const mailLink = (email: string) => `mailto:${encodeURIComponent(email)}`;
/** Where the person starts from, and changes as they like. */
export const greeting = (contact: string) => `Hola, ${contact.trim().split(/\s+/)[0]}. `;
