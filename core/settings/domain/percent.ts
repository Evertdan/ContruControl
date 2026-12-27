/** Moves the point in the text, so no rate goes through a binary fraction. What is not a number stays as it was written, for the server to refuse it. */
function move(text: string, places: number): string {
  const [, whole, decimals = ''] = /^(\d+)(?:\.(\d*))?$/.exec(text.trim()) ?? [];
  if (whole === undefined) return text.trim();
  const digits = whole + decimals;
  const point = whole.length + places;
  const padded = point < 1 ? '0'.repeat(1 - point) + digits : digits.padEnd(point, '0');
  const at = Math.max(point, 1);
  const [left, right] = [padded.slice(0, at).replace(/^0+(?=\d)/, ''), padded.slice(at).replace(/0+$/, '')];
  return right ? `${left}.${right}` : left;
}

/** "0.16" is shown as "16". */
export const toPercent = (rate: string) => move(rate, 2);
/** "16" is saved as "0.16". */
export const toRate = (percent: string) => move(percent, -2);
