import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import type * as Queue from '@/lib/offline/queue';
import type * as Store from '@/lib/offline/store';
import { openPhone } from './offline';

declare const offline: typeof Queue & typeof Store;

const flow = { from: '2026-01-01', to: '2026-01-31', cash_in_cents: 485_000_00, cash_in_count: 4, cash_out_cents: 312_000_00, cash_out_count: 1, flow_cents: 173_000_00 };
const summary = { current: flow, previous: { ...flow, flow_cents: -20_000_00 }, receivable: { total_cents: 175_044_00, overdue_cents: 85_000_00, next_due_date: null }, payable: { total_cents: 48_430_00, overdue_cents: 0, next_due_date: '2026-01-31' } };
const listed = {
  id: '60000000-0000-4000-8000-000000000001', folio: 'TRX-2026-0001', version: 1, type: 'expense', status: 'pending', category: 'machinery_rental', description: 'Renta de retroexcavadora', occurred_on: '2026-01-26',
  subtotal_cents: 24_350_00, tax_cents: 0, total_cents: 24_350_00, payment_method: 'cash', has_invoice: false, source_type: 'direct', created_by: 'luis', project_name: 'Casa García',
};

async function open(page: Page, role: string) {
  const asked: string[] = [];
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'yo', profile: { name: 'Roberto' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p'] } } }));
  await page.route('**/api/finance/summary?**', (route) => {
    const { search, searchParams } = new URL(route.request().url());
    asked.push(search);
    return route.fulfill({ json: { ...summary, current: { ...flow, ...Object.fromEntries(searchParams) } } });
  });
  await page.route('**/api/transactions?**', (route) => route.fulfill({ json: { data: [listed], next_cursor: null } }));
  await page.goto('/finanzas');
  return asked;
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('the panel shows the flow of the month, what is owed and the latest movements', async ({ page, isMobile }) => {
  const asked = await open(page, 'admin');
  await expect(page.getByText('$173,000.00', { exact: true })).toBeVisible();
  await expect(page.getByText('Enero 2026, todas las obras').filter({ visible: true })).toBeVisible();
  const shown = isMobile ? ['Cobrado $485,000.00 menos gastado $312,000.00', 'El flujo no es utilidad: incluye anticipos de trabajo por hacer.'] : ['Cobrado', '$485,000.00', '4 cobros', 'Gastado', '$312,000.00', '1 gasto', 'No es utilidad: incluye anticipos'];
  for (const text of [...shown, 'Periodo anterior: -$20,000.00', '$85,000.00 ya vencidos', 'Lo más próximo vence el 31 ene 2026.']) await expect(page.getByText(text, { exact: true }).filter({ visible: true })).toBeVisible();
  for (const name of ['Flujo del mes', 'Movimientos']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver cuentas' })).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Renta de retroexcavadora' }).filter({ visible: true })).toHaveAttribute('href', `/finanzas/${listed.id}`);
  expect(asked).toEqual(['?from=2026-01-01&to=2026-01-31']);
  expect(await violations(page)).toEqual([]);
});

test('another period is chosen', async ({ page }) => {
  const asked = await open(page, 'manager');
  const choose = async (name: string) => { await page.getByRole('button', { name: 'Elegir periodo' }).click(); await page.getByRole('radio', { name, exact: true }).check(); };
  const apply = () => page.getByRole('button', { name: 'Aplicar' }).click();
  await choose('Mes anterior');
  await apply();
  await expect(page.getByText('Diciembre 2025, tus obras').filter({ visible: true })).toBeVisible();
  await choose('Este año');
  await apply();
  await expect(page.getByRole('heading', { name: 'Flujo del periodo' })).toBeVisible();
  await expect(page.getByText('2026, tus obras', { exact: true }).filter({ visible: true })).toBeVisible();
  await choose('Otro');
  await page.getByLabel('Desde').fill('2026-02-10');
  await page.getByLabel('Hasta').fill('2026-01-05');
  await apply();
  await expect(page.getByText('La fecha final debe ser igual o posterior a la inicial.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Desde').fill('2026-01-01');
  await apply();
  await expect.poll(() => asked.at(-1)).toBe('?from=2026-01-01&to=2026-01-05');
  expect(asked.slice(1, 3)).toEqual(['?from=2025-12-01&to=2025-12-31', '?from=2026-01-01&to=2026-12-31']);
});

test('a resident only finds their own expenses', async ({ page }) => {
  const asked = await open(page, 'resident');
  await expect(page.getByText('Solo ves los que tú registras').filter({ visible: true })).toBeVisible();
  expect(asked).toEqual([]);
});

test('the panel leads to the reports, and on a desktop filters its movements', async ({ page, isMobile }) => {
  await open(page, 'admin');
  await expect(page.getByRole('link', { name: 'Reportes', exact: true }).filter({ visible: true }).and(page.locator('[href="/reportes"].cc-btn'))).toHaveCount(1);
  if (isMobile) return expect(page.getByRole('button', { name: 'Filtrar' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await page.getByRole('radio', { name: 'Por autorizar' }).check();
  const asked = page.waitForRequest((request) => request.url().includes('/api/transactions?limit=5&status=pending'));
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await asked;
  await expect(page.getByRole('button', { name: 'Filtrar (1)' })).toBeVisible();
});

test('a list that does not load leads to what still waits in this device', async ({ page }) => {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'yo', profile: { name: 'Roberto' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [] } } }));
  await page.route('**/api/sync/**', (route) => route.fulfill({ status: 500, json: {} }));
  await page.route('**/api/transactions?**', (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto('/finanzas/movimientos');
  await expect(page.getByText('No pudimos cargar los movimientos')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver pendientes' })).toHaveCount(0);
  await openPhone(page);
  await page.evaluate(async () => {
    const store = await offline.LocalStore.open({ userId: 'yo', organizationId: 'a' });
    await offline.capture(store, 'quote.upsert', { id: 'one', project_name: 'Casa' }, []);
    store.close();
  });
  await page.goto('/finanzas/movimientos');
  await expect(page.getByText('Lo que guardaste sigue en este dispositivo.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver pendientes' })).toHaveAttribute('href', '/pendientes');
  expect(await violations(page)).toEqual([]);
});
