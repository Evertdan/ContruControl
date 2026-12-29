const grouped = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/;
const decimalComma = /^(0,\d+|\d+,\d{1,2})$/;

/**
 * A number as a person writes it in Mexico, with a point and without commas: `1,250.50` is `1250.50`, and `2,5`,
 * of some keyboards, is `2.5`. Any other text with commas, such as `1,2,3`, stays as it is, for who checks it to
 * refuse it instead of guessing. A text without commas does not change.
 */
export function numberText(text: string): string {
  const written = text.trim();
  return grouped.test(written) ? written.replaceAll(',', '') : decimalComma.test(written) ? written.replace(',', '.') : text;
}
