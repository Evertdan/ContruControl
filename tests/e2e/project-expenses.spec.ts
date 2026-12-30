import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const row = { folio: 'GAS-2026-0001', version: 1, type: 'expense', category: 'material', subtotal_cents: 0, tax_cents: 0, payment_method: 'cash', has_invoice: false, source_type: 'manual', created_by: 'u', project_id: 'p1', project_name: 'Casa García', required_approver: null, decision_reason: null };
const rows = [
  { ...row, id: 't1', status: 'pending', description: 'Renta de retroexcavadora', occurred_on: '2026-01-26', total_cents: 24_350_00, budget_category_id: 'b2' },
  { ...row, id: 't2', status: 'approved', description: 'Cemento, 50 bultos', occurred_on: '2026-01-18', total_cents: 9_250_00, budget_category_id: null },
];
const line = (id: string | null, name: string, spent_cents: number) => ({ id, name, budget_cents: 100_000_00, spent_cents, committed_cents: 0, available_cents: 0, status: 'on_track' });

async function open(page: Page, role: string) {
  const asked: string[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route(/\/api\/(projects|transactions)/, (route) => {
    const { pathname, search } = new URL(route.request().url());
    asked.push(pathname + search);
    if (pathname === '/api/transactions') return route.fulfill({ json: { data: rows, next_cursor: null } });
    if (pathname.endsWith('/budget-report')) return route.fulfill({ json: { project: { id: 'p1', name: 'Casa García' }, lines: [line('b1', 'Estructura', 108_000_00), line('b2', 'Cimentación', 0), line(null, 'Sin partida', 77_500_00)], totals: { budget_cents: 425_000_00, spent_cents: 185_500_00, committed_cents: 0, available_cents: 0 } } });
    if (pathname.endsWith('/summary')) return route.fulfill({ json: { pending_expenses: { count: 1, total_cents: 24_350_00 } } });
    return route.fulfill({ json: { id: 'p1', name: 'Casa García', status: 'active' } });
  });
  await page.goto('/proyectos/p1/gastos');
  return asked;
}

test('it separates what was spent by line from what waits for approval', async ({ page }) => {
  const asked = await open(page, 'manager');
  const spent = page.getByRole('region', { name: 'Ejercido, sin IVA' });
  await expect(spent.getByText('$185,500.00')).toBeVisible();
  await expect(spent.getByRole('link', { name: 'Estructura' })).toHaveAttribute('href', '/proyectos/p1/presupuesto/b1');
  await expect(spent.getByText('Cimentación')).toHaveCount(0);
  await expect(spent.getByText('Por autorizar: $24,350.00, con IVA, en 1 gasto. Todavía no se suma.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Renta de retroexcavadora/ }).filter({ visible: true })).toHaveAttribute('href', '/finanzas/t1');
  await expect(page.getByText('Cimentación').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Registrar gasto' })).toHaveAttribute('href', '/finanzas/gasto?obra=p1');
  expect(asked).toContain('/api/transactions?project_id=p1&type=expense');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
});

test('a resident finds their expenses, and nothing asks for the costs', async ({ page }) => {
  const asked = await open(page, 'resident');
  await expect(page.getByRole('link', { name: /Cemento, 50 bultos/ }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Ejercido')).toHaveCount(0);
  expect(asked.filter((path) => /budget-report|summary/.test(path))).toEqual([]);
});
