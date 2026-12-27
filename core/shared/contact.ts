/** The 10 digits of a Mexican phone, or nothing if it is not one. Accepts spaces, dashes and the country code. */
export function parsePhone(text: string): string | undefined {
  if (/[^\d\s()+.-]/.test(text)) return undefined;
  const digits = text.replace(/\D/g, '');
  // 52 is Mexico; the 1 after it was used for mobile phones until 2019.
  const local = digits.length > 10 ? digits.replace(/^52(1(?=\d{10}$))?/, '') : digits;
  return /^[1-9]\d{9}$/.test(local) ? local : undefined;
}

/** The RFC in capital letters, or nothing if its shape or its date is wrong. Four letters for a person, three for a company. */
export function parseRfc(text: string): string | undefined {
  const rfc = text.toUpperCase().replace(/[\s-]/g, '');
  const [, year, month, day] = /^[A-ZÑ&]{3,4}(\d{2})(\d{2})(\d{2})[A-Z\d]{2}[A\d]$/.exec(rfc) ?? [];
  if (!day) return undefined;
  // The century is unknown: 2000 makes February 29 valid in "00", as in a real RFC.
  const date = new Date(Date.UTC(2000 + Number(year), Number(month) - 1, Number(day)));
  return date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day) ? rfc : undefined;
}

/** `771 555 0100`, as people read it. */
export const formatPhone = (phone: string): string => phone.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3');
