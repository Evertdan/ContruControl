import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [garcia, norte] = [{ id: 'p1', name: 'Casa García' }, { id: 'p2', name: 'Bodega Norte' }];
const concept = (id: string, name: string, cents: number, more = {}) => ({ id, name, unit: 'lote', category: 'Obra negra', quantity: '1', estimated_quantity: '0', pending_quantity: '1', unit_price_cents: cents, total_price_cents: cents, estimated_cents: 0, ...more });
const estimable = { items: [concept('c1', 'Cimentación', 25_000_00), concept('c2', 'Muros planta baja', 15_000_00), concept('c3', 'Losa', 10_000_00, { estimated_quantity: '0.5', pending_quantity: '0.5', estimated_cents: 5_000_00 })], contract: { total_cents: 100_000_00, collected_cents: 45_000_00, pending_cents: 55_000_00, estimated_cents: 45_000_00 }, tax_rate: '0.16', rounding_cents: 0, advance: { rate: '0.3', collected_cents: 30_000_00, amortized_cents: 13_500_00, pending_cents: 16_500_00 } };
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path = '/estimaciones/nueva?obra=p1', { role = 'manager', open = estimable as object, saved = {} as object } = {}) {
  const sent: { method: string; body: Record<string, unknown> }[] = [];
  await page.clock.setFixedTime(new Date('2026-01-22T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1', 'p2'], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [garcia, norte], next_cursor: null } }));
  await page.route('**/api/projects/*/estimable*', (route) => route.fulfill({ json: open }));
  await page.route(/\/api\/estimates(\/e1)?$/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: saved });
    sent.push({ method: route.request().method(), body: route.request().postDataJSON() });
    return route.fulfill({ json: { id: 'e1' } });
  });
  await page.goto(path);
  return sent;
}
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Agregar concepto' });
async function add(page: Page, name: string) {
  await page.getByRole('button', { name: 'Agregar concepto' }).click();
  await sheet(page).getByLabel('Concepto').selectOption({ label: name });
  await sheet(page).getByRole('button', { name: 'Agregar', exact: true }).click();
}
// A phone shows each concept in its card, and a desktop in a row of the table.
const concepts = (page: Page, isMobile: boolean, name: string) => (isMobile ? page.getByRole('region', { name }) : page.getByRole('row', { name }));
const percent = (page: Page, isMobile: boolean, name: string) => concepts(page, isMobile, name).getByRole('textbox');
const shown = (page: Page, text: string) => page.getByText(text).filter({ visible: true });

test('$37,000 with 30 % of the advance and the tax is $30,044', async ({ page, isMobile }) => {
  const sent = await open(page);
  await expect(page.getByLabel('Obra', { exact: true })).toHaveValue('p1');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Agrega al menos un concepto.')).toBeVisible();
  await add(page, 'Cimentación');
  await add(page, 'Muros planta baja');
  const walls = percent(page, isMobile, 'Muros planta baja');
  await walls.fill('101');
  await expect(shown(page, 'Escribe un avance mayor a 0 y de hasta 100%.')).toBeVisible();
  await walls.fill('80');
  const amounts = page.getByRole('region', { name: 'A cobrar' });
  for (const text of ['$37,000.00', '−$11,100.00', '$4,144.00', '$30,044.00']) await expect(amounts.getByText(text)).toBeVisible();
  await expect(concepts(page, isMobile, 'Muros planta baja').getByText('$12,000.00')).toBeVisible();
  const advance = page.getByRole('region', { name: 'Anticipo', exact: true });
  for (const text of ['$30,000.00', '$13,500.00', '$5,400.00']) await expect(advance.getByText(text)).toBeVisible();
  const contract = page.getByRole('region', { name: 'Contrato, sin IVA' });
  for (const text of ['$100,000.00', '$45,000.00', '$55,000.00']) await expect(contract.getByText(text)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel(/Descontar anticipo, 30%/).uncheck();
  await expect(amounts.getByText('$42,920.00')).toBeVisible();
  await page.getByLabel(/Descontar anticipo, 30%/).check();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page).toHaveURL(/\/estimaciones\/[0-9a-f-]{36}$/);
  expect(sent).toEqual([{ method: 'POST', body: { id: expect.any(String), project_id: 'p1', issue_date: '2026-01-22', due_date: '2026-01-29', notes: null, amortization_rate: '0.3', items: [{ budget_item_id: 'c1', quantity: '1' }, { budget_item_id: 'c2', quantity: '0.8' }] } }]);
});

test('a resident says how much was built and sees no amount', async ({ page }) => {
  const items = estimable.items.map(({ id, name, unit, category, quantity, estimated_quantity, pending_quantity }) => ({ id, name, unit, category, quantity, estimated_quantity, pending_quantity }));
  const sent = await open(page, undefined, { role: 'resident', open: { items } });
  await page.getByRole('button', { name: 'Agregar concepto' }).click();
  await expect(sheet(page).getByLabel('Avance a cobrar %')).toHaveValue('100');
  await expect(page.getByText(/\$|anticipo|importe|contratado/i)).toHaveCount(0);
  await sheet(page).getByRole('button', { name: 'Cancelar' }).click();
  await add(page, 'Cimentación');
  await add(page, 'Losa');
  await expect(shown(page, 'Son 0.5 de 1 lote. Quedan 50% por estimar.')).toBeVisible();
  await expect(page.getByText(/\$|anticipo|importe|contratado/i)).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]!.body).not.toHaveProperty('amortization_rate');
});

test('a draft is edited with its version, and one that was sent is not', async ({ page, isMobile }) => {
  const saved = { id: 'e1', version: 4, status: 'draft', project_id: 'p1', issue_date: '2026-01-20', due_date: '2026-01-30', notes: 'Avance de enero', amortization_rate: '0', items: [{ budget_item_id: 'c2', name: 'Muros planta baja', quantity: '0.8' }] };
  const sent = await open(page, '/estimaciones/e1/editar', { saved });
  await expect(percent(page, isMobile, 'Muros planta baja')).toHaveValue('80');
  await expect(page.getByLabel(/Descontar anticipo/)).not.toBeChecked();
  await percent(page, isMobile, 'Muros planta baja').fill('90');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect.poll(() => sent).toEqual([{ method: 'PATCH', body: { version: 4, issue_date: '2026-01-20', due_date: '2026-01-30', notes: 'Avance de enero', amortization_rate: '0', items: [{ budget_item_id: 'c2', quantity: '0.9' }] } }]);
  await page.waitForURL('**/estimaciones/e1');
  await open(page, '/estimaciones/e1/editar', { saved: { ...saved, status: 'sent' } });
  await expect(page.getByText('Esta estimación ya no es un borrador')).toBeVisible();
});

test('a concept is added from its sheet, within what is left', async ({ page, isMobile }) => {
  await open(page);
  await page.getByRole('button', { name: 'Agregar concepto' }).click();
  await expect(sheet(page).getByText('Solo aparecen conceptos con avance por cobrar.')).toBeVisible();
  await sheet(page).getByLabel('Concepto').selectOption({ label: 'Losa' });
  const field = sheet(page).getByLabel('Avance a cobrar %');
  await field.fill('60');
  await expect(sheet(page).getByText('Escribe un avance mayor a 0 y de hasta 50%.')).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(sheet(page)).toBeVisible();
  await field.fill('40');
  await expect(sheet(page).getByText('$4,000.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await sheet(page).getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(percent(page, isMobile, 'Losa')).toHaveValue('40');
  if (!isMobile) return;
  const card = concepts(page, isMobile, 'Losa');
  const [input, amount] = [await percent(page, isMobile, 'Losa').boundingBox(), await card.getByText('$4,000.00').boundingBox()];
  expect(amount!.x).toBeGreaterThan(input!.x + input!.width);
  expect(amount!.y).toBeLessThan(input!.y + input!.height);
  expect(amount!.height, 'the amount fits in one line').toBeLessThanOrEqual(48);
});

test('what was withheld has its own line in the advance and the contract, only when there is some', async ({ page }) => {
  await open(page);
  await add(page, 'Cimentación');
  await expect(page.getByRole('region', { name: 'Contrato, sin IVA' })).toBeVisible();
  await expect(page.getByText('ISR retenido')).toHaveCount(0);
  await open(page, undefined, { open: { ...estimable, contract: { ...estimable.contract, collected_cents: 44_500_00, withheld_cents: 500_00 }, advance: { ...estimable.advance, collected_cents: 29_700_00, withheld_cents: 300_00 } } });
  await add(page, 'Cimentación');
  await expect(page.getByRole('region', { name: 'Anticipo' })).toContainText('Recibido$29,700.00ISR retenido$300.00');
  await expect(page.getByRole('region', { name: 'Contrato, sin IVA' })).toContainText('Ya cobrado$44,500.00ISR retenido$500.00');
});

test('a desktop shows the work in a table with its total, and the amounts beside it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A phone shows cards.');
  await open(page);
  await add(page, 'Cimentación');
  await add(page, 'Muros planta baja');
  const table = page.getByRole('table', { name: 'Trabajo ejecutado' });
  await expect(table.getByRole('columnheader')).toHaveText(['Concepto', 'Contratado', 'Avance a cobrar %', 'Importe', 'Quitar']);
  await expect(table.getByRole('row', { name: 'Total' })).toContainText('$40,000.00');
  const [left, right] = [await table.boundingBox(), await page.getByRole('region', { name: 'A cobrar' }).boundingBox()];
  expect(right!.x).toBeGreaterThan(left!.x + left!.width);
  await table.getByRole('button', { name: 'Quitar Muros planta baja' }).click();
  await expect(table.getByRole('row', { name: 'Total' })).toContainText('$25,000.00');
});

test('saving is at the foot of a phone and beside the title of a desktop', async ({ page, isMobile }) => {
  await open(page);
  const save = page.getByRole('button', { name: 'Guardar borrador' });
  await expect(save).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Acción principal' }).getByRole('button', { name: 'Guardar borrador' })).toHaveCount(isMobile ? 1 : 0);
  if (isMobile) return;
  const [button, work] = [await save.boundingBox(), await page.getByRole('table').or(page.getByRole('region', { name: 'Trabajo ejecutado' })).first().boundingBox()];
  expect(button!.y + button!.height).toBeLessThan(work!.y);
});

test('an exempt project has no VAT, and its last estimate returns all that is pending', async ({ page }) => {
  await open(page, undefined, { open: { ...estimable, tax_kind: 'exempt', tax_rate: '0', items: estimable.items.slice(0, 2), contract: { ...estimable.contract, total_cents: 85_000_00 }, advance: { ...estimable.advance, pending_cents: 41_500_00 } } });
  await add(page, 'Cimentación');
  const amounts = page.getByRole('region', { name: 'A cobrar' });
  await expect(amounts).toContainText('−$7,500.00');
  await expect(amounts).toContainText('Exento de IVA$0.00');
  await expect(page.getByText(/IVA 0|con IVA/i)).toHaveCount(0);
  await page.getByLabel(/Descontar anticipo/).uncheck();
  await expect(amounts).toContainText('$25,000.00');
  await add(page, 'Muros planta baja');
  await expect(page.getByText('Es la última estimación: descuenta el anticipo pendiente, $40,000.00.')).toBeVisible();
  await expect(page.getByText(/quedan \$1,500.00 de anticipo sin descontar/)).toBeVisible();
  await expect(page.getByLabel(/Descontar anticipo/)).toHaveCount(0);
  await expect(amounts).toContainText('−$40,000.00');
  expect(await violations(page)).toEqual([]);
});
