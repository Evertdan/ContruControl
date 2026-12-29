import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [garcia, norte] = [{ id: 'p1', name: 'Casa García' }, { id: 'p2', name: 'Bodega Norte' }];
const concept = (id: string, name: string, cents: number, more = {}) => ({ id, name, unit: 'lote', category: 'Obra negra', quantity: '1', estimated_quantity: '0', pending_quantity: '1', unit_price_cents: cents, total_price_cents: cents, estimated_cents: 0, ...more });
const estimable = { items: [concept('c1', 'Cimentación', 25_000_00), concept('c2', 'Muros planta baja', 15_000_00), concept('c3', 'Losa', 10_000_00, { estimated_quantity: '0.5', pending_quantity: '0.5', estimated_cents: 5_000_00 })], tax_rate: '0.16', rounding_cents: 0, advance: { rate: '0.3', collected_cents: 30_000_00, amortized_cents: 13_500_00, pending_cents: 16_500_00 } };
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
const add = (page: Page, name: string) => page.getByLabel('Agregar concepto').selectOption({ label: name });

test('$37,000 with 30 % of the advance and the tax is $30,044', async ({ page }) => {
  const sent = await open(page);
  await expect(page.getByLabel('Obra', { exact: true })).toHaveValue('p1');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Agrega al menos un concepto.')).toBeVisible();
  await add(page, 'Cimentación · quedan 100%');
  await add(page, 'Muros planta baja · quedan 100%');
  const walls = page.getByRole('region', { name: 'Muros planta baja' }).getByLabel('Avance a cobrar %');
  await walls.fill('101');
  await expect(page.getByText('Escribe un avance mayor a 0 y de hasta 100%.')).toBeVisible();
  await walls.fill('80');
  const amounts = page.getByRole('region', { name: 'A cobrar' });
  for (const text of ['$37,000.00', '−$11,100.00', '$4,144.00', '$30,044.00']) await expect(amounts.getByText(text)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Muros planta baja' }).getByText('$12,000.00')).toBeVisible();
  const advance = page.getByRole('region', { name: 'Anticipo', exact: true });
  for (const text of ['$30,000.00', '$13,500.00', '$5,400.00']) await expect(advance.getByText(text)).toBeVisible();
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
  await add(page, 'Losa · quedan 50%');
  await expect(page.getByText('Son 0.5 de 1 lote. Quedan 50% por estimar.')).toBeVisible();
  await expect(page.getByText(/\$|anticipo|importe/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]!.body).not.toHaveProperty('amortization_rate');
});

test('a draft is edited with its version, and one that was sent is not', async ({ page }) => {
  const saved = { id: 'e1', version: 4, status: 'draft', project_id: 'p1', issue_date: '2026-01-20', due_date: '2026-01-30', notes: 'Avance de enero', amortization_rate: '0', items: [{ budget_item_id: 'c2', name: 'Muros planta baja', quantity: '0.8' }] };
  const sent = await open(page, '/estimaciones/e1/editar', { saved });
  await expect(page.getByLabel('Avance a cobrar %')).toHaveValue('80');
  await expect(page.getByLabel(/Descontar anticipo/)).not.toBeChecked();
  await page.getByLabel('Avance a cobrar %').fill('90');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect.poll(() => sent).toEqual([{ method: 'PATCH', body: { version: 4, issue_date: '2026-01-20', due_date: '2026-01-30', notes: 'Avance de enero', amortization_rate: '0', items: [{ budget_item_id: 'c2', quantity: '0.9' }] } }]);
  await page.waitForURL('**/estimaciones/e1');
  await open(page, '/estimaciones/e1/editar', { saved: { ...saved, status: 'sent' } });
  await expect(page.getByText('Esta estimación ya no es un borrador')).toBeVisible();
});
