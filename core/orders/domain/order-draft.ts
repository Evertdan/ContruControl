import { centsOf, dec, decimalText, mul } from '@/core/shared/money';

/** As the person writes it. The price starts with the one of the catalog. */
export type LineDraft = { id: string; product_id: string; name: string; unit: string; quantity: string; price: string; budget_category_id: string };
export type FormDraft = { supplier_id: string; location_id: string; required_date: string; notes: string; lines: LineDraft[] };

/** `12,5` is what some keyboards write for `12.5`. Zero is an amount too. */
export const amountOf = (text: string): string | undefined => {
  const amount = text.trim().replace(/^(\d+),(\d{1,2})$/, '$1.$2').replace(/,(?=\d{3}\b)/g, '');
  return /^\d{1,8}(\.\d{1,4})?$/.test(amount) ? decimalText(dec(amount)) : undefined;
};
const quantityOf = (text: string): string | undefined => { const amount = amountOf(text); return amount === '0' ? undefined : amount; };

/** What each line and the whole order cost, with the arithmetic of the server. A line that is not finished counts nothing. */
export function amountsOf(lines: LineDraft[], taxRate: string) {
  const each = lines.map(({ quantity, price }) => {
    const [count, cents] = [quantityOf(quantity), centsOf(price)];
    return count && cents !== undefined ? mul(BigInt(cents), count) : 0n;
  });
  const subtotal = each.reduce((sum, one) => sum + one, 0n);
  const tax = mul(subtotal, taxRate);
  return { each, subtotal, tax, total: subtotal + tax };
}

/** What is missing, by field: `quantity.<line>`, `price.<line>` and `category.<line>` for the ones of a material. A draft may still have none. */
export function checkOrder({ supplier_id, location_id, lines }: FormDraft, { isForProject, isDraft }: { isForProject: boolean; isDraft: boolean }): Record<string, string> {
  const wrong: Record<string, string> = {};
  if (!supplier_id) wrong.supplier_id = 'Elige un proveedor.';
  if (!location_id) wrong.location_id = 'Elige dónde se entrega.';
  if (lines.length === 0 && !isDraft) wrong.lines = 'Agrega al menos un material.';
  for (const { id, quantity, price, budget_category_id } of lines) {
    if (!quantityOf(quantity)) wrong[`quantity.${id}`] = 'Escribe una cantidad mayor que cero.';
    if (centsOf(price) === undefined) wrong[`price.${id}`] = 'Escribe el precio.';
    if (isForProject && !budget_category_id) wrong[`category.${id}`] = 'Elige una partida.';
  }
  return wrong;
}

/** What is saved, once there is nothing to correct. */
export const orderOf = (id: string, { supplier_id, location_id, required_date, notes, lines }: FormDraft) => ({
  id, supplier_id, location_id, required_date: required_date || null, notes: notes.trim() || null,
  items: lines.map((one) => ({ id: one.id, product_id: one.product_id, budget_category_id: one.budget_category_id || null, quantity: quantityOf(one.quantity)!, unit_price_cents: centsOf(one.price)! })),
});
