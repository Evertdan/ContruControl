import { expect, test } from 'vitest';
import { asCopy, bodyOf, costOf, draftOf, hasShare, newDraft, priceOf, step, totalCost, withLine, withoutLine, withQuantity, withTemplate, withWork } from './draft.ts';

test('what is written travels as the server reads it', () => {
  const draft = { ...newDraft('q'), client: { id: 'c', name: 'García' }, project_name: 'Casa', surface_m2: ' 1,200.50 ', levels: '2' };
  expect(bodyOf(draft)).toMatchObject({ client_id: 'c', project_name: 'Casa', surface_m2: '1200.50', levels: 2 });
  expect(bodyOf({ ...draft, client: undefined, surface_m2: '', levels: '' })).toMatchObject({ client_id: null, surface_m2: null, levels: null });
});

test('a decimal comma is a point, and what cannot be read goes as it was written', () => {
  const written = { ...newDraft('q'), surface_m2: '120,5', levels: '1,2,3', markup: '12,5', advance: '1.250,50', validity_days: '1,5' };
  expect(bodyOf(written)).toMatchObject({ surface_m2: '120.5', levels: '1,2,3', markup_rate: '0.125', advance_rate: '1.250,50', validity_days: 1.5 });
  expect([step('2,5', 1, 0), step('1,250', 1, 0)]).toEqual(['3.5', '1251']);
  const line = { id: 'l', concept_id: null, name: 'Muro', category: '', unit: 'm²', unit_cost_cents: 100_00, isManual: true };
  expect([costOf({ ...line, quantity: '2,5' }), costOf({ ...line, quantity: '1,2,3' })]).toEqual([250_00n, undefined]);
  expect(bodyOf({ ...written, lines: [{ ...line, quantity: '2,5' }, { ...line, quantity: ',5' }] }).items.map(({ quantity }) => quantity)).toEqual(['2.5', ',5']);
});

test('the buttons add and take away, but not below the minimum', () => {
  expect([step('120.5', 10, 0), step('0.3', -0.1, 0), step('3', -10, 0), step('', 1, 1), step('dos', 1, 1)]).toEqual(['130.5', '0.2', '0', '1', '1']);
});

const wall = { concept_id: 'wall', name: 'Muro', category: 'Albañilería', unit: 'm²', cost_cents: 420_00, fixed_quantity: '0', per_m2: '2.4', per_level: '3' };
const pit = { ...wall, concept_id: 'pit', name: 'Cimentación', cost_cents: 1_000_00, fixed_quantity: '18', per_m2: '0', per_level: '0' };
const house = { id: 'house', name: 'Casa', items: [wall, pit] };
const ids = () => { let last = 0; return () => String(++last); };
const quantities = ({ lines }: { lines: { name: string; quantity: string }[] }) => Object.fromEntries(lines.map(({ name, quantity }) => [name, quantity]));

test('a new surface calculates again, except what somebody wrote', () => {
  const quoted = withTemplate({ ...newDraft('q'), surface_m2: '100', levels: '2' }, house, ids());
  expect(quantities(quoted)).toEqual({ Muro: '246', Cimentación: '18' });
  expect(totalCost(quoted)).toBe(121_320_00n);
  const written = withQuantity(quoted, quoted.lines[1]!.id, '20');
  expect(quantities(withWork(written, { surface_m2: '1,200.5' }))).toEqual({ Muro: '2887.2', Cimentación: '20' });
  // While the surface cannot be read, what was there stays.
  expect(quantities(withWork(written, { surface_m2: '12x' }))).toEqual({ Muro: '246', Cimentación: '20' });
});

test('another template keeps what somebody wrote and does not repeat it', () => {
  const quoted = withTemplate({ ...newDraft('q'), surface_m2: '100' }, house, ids());
  const written = withQuantity(quoted, quoted.lines[0]!.id, '50');
  expect(quantities(withTemplate(written, { ...house, id: 'other', items: [wall] }, ids()))).toEqual({ Muro: '50' });
  const without = withTemplate(written, undefined, ids());
  expect([quantities(without), without.template]).toEqual([{ Muro: '50' }, undefined]);
});

test('a quantity that cannot be read has no cost, and the server says what is wrong', () => {
  const [line] = withTemplate(newDraft('q'), house, ids()).lines;
  expect([costOf({ ...line!, quantity: 'dos' }), costOf({ ...line!, quantity: '1,000.5' })]).toEqual([undefined, 420_210_00n]);
  expect(bodyOf({ ...newDraft('q'), lines: [{ ...line!, quantity: '1,007.5', isManual: true }, { ...line!, quantity: 'dos' }] }).items.map(({ quantity, quantity_is_manual }) => [quantity, quantity_is_manual])).toEqual([['1007.5', true], ['dos', false]]);
});

test('what is added by hand stays with another surface or template', () => {
  const quoted = withTemplate({ ...newDraft('q'), surface_m2: '100' }, house, ids());
  const added = withLine(quoted, { id: 'mine', concept_id: null, name: 'Enjarre', category: '', unit: 'm²', unit_cost_cents: 130_00, quantity: '180', isManual: true });
  expect(quantities(withTemplate(withWork(withoutLine(added, quoted.lines[0]!.id), { surface_m2: '50' }), undefined, ids()))).toEqual({ Enjarre: '180' });
});

test('the price of the guide: 25 % over a cost of $425,000', () => {
  const line = { id: 'one', concept_id: null, name: 'Obra', category: '', unit: 'lote', unit_cost_cents: 425_000_00, quantity: '1', isManual: true };
  const draft = { ...newDraft('q'), lines: [line], markup: '25' };
  expect(priceOf(draft, '0.16')).toMatchObject({ profit: 106_250_00n, tax: 85_000_00n, total: 616_250_00n });
  expect([priceOf({ ...draft, markup: '' }, '0.16'), priceOf({ ...draft, markup: 'mucho' }, '0.16'), priceOf({ ...draft, lines: [{ ...line, quantity: 'dos' }] }, '0.16')]).toEqual([undefined, undefined, undefined]);
});

test('an exempt price has the VAT of the materials in its cost, and needs their share', () => {
  const line = { id: 'one', concept_id: null, name: 'Obra', category: '', unit: 'lote', unit_cost_cents: 425_000_00, quantity: '1', isManual: true };
  const draft = { ...newDraft('q'), lines: [line], markup: '25', tax_kind: 'exempt' as const, material_share: '60' };
  expect(priceOf(draft, '0.16')).toMatchObject({ materialTax: 40_800_00n, cost: 465_800_00n, profit: 116_450_00n, tax: 0n, total: 582_250_00n });
  expect(bodyOf(draft)).toMatchObject({ tax_kind: 'exempt', material_share: '0.6' });
  expect([priceOf({ ...draft, material_share: '' }, '0.16'), bodyOf({ ...draft, material_share: '' }).material_share, bodyOf({ ...draft, tax_kind: 'general' }).material_share]).toEqual([undefined, null, undefined]);
});

test.each([['0', 531_250_00n], ['100', 616_250_00n], ['150', undefined], ['60 %', undefined], ['mucho', undefined]])('with %s %% of material the preview answers as the server', (material_share, total) => {
  const line = { id: 'one', concept_id: null, name: 'Obra', category: '', unit: 'lote', unit_cost_cents: 425_000_00, quantity: '1', isManual: true };
  expect(priceOf({ ...newDraft('q'), lines: [line], markup: '25', tax_kind: 'exempt', material_share }, '0.16')?.total).toBe(total);
  expect(hasShare(material_share)).toBe(total !== undefined);
});

test('a draft kept before the kinds of VAT is general, and does not say it', () => {
  const { tax_kind: _, ...old } = { ...newDraft('q'), markup: '25', lines: [] };
  expect(priceOf(old, '0.16')).toMatchObject({ total: 0n });
  expect(JSON.stringify(bodyOf(old))).not.toMatch(/tax_kind|material_share/);
});

test('the conditions travel as the server reads them', () => {
  const draft = { ...newDraft('q'), markup: '25', advance: '50', payment_terms: 'Quincenal', validity_days: '15', notes: 'Sin mobiliario' };
  expect(bodyOf(draft)).toMatchObject({ markup_rate: '0.25', advance_rate: '0.5', payment_terms: 'Quincenal', validity_days: 15, notes: 'Sin mobiliario' });
  // Without a profit, or with something that is not a number, it is the server who answers what is missing.
  expect(bodyOf({ ...draft, markup: '', advance: '', levels: 'dos' })).toMatchObject({ markup_rate: '', advance_rate: '0', levels: 'dos' });
});

test('a saved quote opens as it was, and saving it again changes nothing', () => {
  const body = { client_id: 'c', project_name: 'Casa', location: 'Pachuca, Hidalgo', surface_m2: '120.5', levels: 2, validity_days: 15, payment_terms: 'Quincenal', advance_rate: '0.5', markup_rate: '0.255', notes: 'Sin mobiliario', tax_kind: 'exempt' as const, material_share: '0.6' };
  const item = { id: 'one', concept_id: null, name: 'Muro', category: 'Albañilería', unit: 'm²', quantity: '2.5', quantity_is_manual: false, unit_cost_cents: 420_00 };
  const draft = draftOf({ ...body, id: 'q', version: 3, items: [{ ...item, total_cents: 1 }] }, { id: 'c', name: 'García' });
  expect([bodyOf(draft), draft.version]).toEqual([{ ...body, items: [item] }, 3]);
});

test('a copy is another quote with other lines', () => {
  const draft = { ...withTemplate(newDraft('q'), house, () => 'line'), version: 3, project_name: 'Casa' };
  const copy = asCopy(draft, ids());
  expect(copy).toMatchObject({ id: '1', project_name: 'Casa (copia)', lines: [{ id: '2', name: 'Muro' }, { id: '3' }] });
  expect(copy.version).toBeUndefined();
});
