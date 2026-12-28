import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [ana, one] = ['50000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001'];
const matter = (kind: string, severity: string, more = {}) => ({ kind, severity, id: `m-${kind}`, project_id: 'p1', project_name: 'Casa García', title: 'EST-2026-003', amount_cents: null, date: null, ...more });
const flow = (more = {}) => ({ from: '2026-01-01', to: '2026-01-31', cash_in_cents: 485_000_00, cash_in_count: 4, cash_out_cents: 312_000_00, cash_out_count: 38, flow_cents: 173_000_00, ...more });
const home = {
  user_id: ana, organization_id: one, generated_at: '2026-01-28T17:32:00Z', today: '2026-01-28',
  money: { current: flow(), previous: flow({ flow_cents: 200_000_00 }), receivable: { total_cents: 175_044_00, overdue_cents: 0, next_due_date: '2026-01-30' }, payable: { total_cents: 0, overdue_cents: 0, next_due_date: null } },
  projects: { count: 5, latest: [{ id: 'p1', name: 'Casa García', client_name: 'Familia García', money: { estimated_profit_cents: 106_250_00, physical_progress: '0.38', financial_progress: '0.5', is_out_of_step: true } }] },
  people: { site: 23, office: 4, payroll_to_pay_cents: 12_500_00 }, equipment: { available: 3, in_use: 8, in_transit: 0, rented: 0, in_repair: 1 },
  attention: { count: 12, items: [matter('receivable', 'critical', { amount_cents: 30_044_00, date: '2026-01-30' }), matter('budget', 'critical', { title: 'Cimentación', amount_cents: 3_500_00 }), matter('approval', 'warning', { title: 'Renta de retroexcavadora', amount_cents: 24_350_00 })] },
};
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, answer: () => object | null, role = 'admin') {
  const asked: string[] = [];
  await page.clock.setFixedTime(new Date('2026-01-28T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: ana, profile: { name: 'Roberto' }, organization: { id: one, name: 'Constructora López', role, project_ids: [], limits: {} } } }));
  await page.route(/\/api\/dashboard/, (route) => {
    asked.push(new URL(route.request().url()).search);
    const json = answer();
    return json ? route.fulfill({ json }) : route.abort();
  });
  await page.goto('/inicio');
  return asked;
}

test('the start says how the money goes, what cannot wait and how the projects are', async ({ page }) => {
  const asked = await open(page, () => home);
  await expect(page.getByRole('heading', { name: 'Hola, Roberto' })).toBeVisible();
  const amounts = page.getByRole('region', { name: 'Flujo de enero 2026' });
  for (const text of ['$173,000.00', '$27,000.00 menos que el periodo anterior', '$485,000.00', '$312,000.00', '$175,044.00', 'Lo próximo vence el 30 ene 2026']) await expect(amounts.getByText(text)).toBeVisible();
  const attention = page.getByRole('region', { name: 'Requiere tu atención' });
  await expect(attention.getByRole('link', { name: /Cobro vence en 2 días/ })).toHaveAttribute('href', '/finanzas/cobro/m-receivable');
  await expect(attention.getByRole('link', { name: /Cimentación excede su presupuesto/ })).toHaveAttribute('href', '/proyectos/p1/presupuesto/m-budget');
  await expect(attention.getByRole('link', { name: /Gasto por autorizar.*\$24,350\.00/ })).toHaveAttribute('href', '/finanzas/m-approval');
  await expect(attention.getByText('Y 9 más.')).toBeVisible();
  const projects = page.getByRole('region', { name: 'Obras activas' });
  await expect(projects.getByText('Desfasada')).toBeVisible();
  await expect(projects.getByRole('link', { name: 'Ver las 5' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Personal' }).getByText('$12,500.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Año' }).click();
  await expect.poll(() => asked.at(-1)).toBe('?period=year');
});

test('without a signal it shows the last data and says of when it is', async ({ page }) => {
  let answer: object | null = home;
  await open(page, () => answer);
  await expect(page.getByText('$173,000.00')).toBeVisible();
  answer = null;
  await page.reload();
  await expect(page.getByText(/^Estos datos son de hoy \d\d:32\. Pueden haber cambiado\.$/)).toBeVisible();
  await expect(page.getByText('$173,000.00')).toBeVisible();
  // Another period was never kept.
  await page.getByRole('button', { name: 'Trimestre' }).click();
  await expect(page.getByText('No pudimos cargar tu resumen')).toBeVisible();
  answer = home;
  await page.getByRole('button', { name: 'Mes', exact: true }).click();
  await expect(page.getByText(/^Estos datos son de/)).toHaveCount(0);
});

test('who does not see amounts gets none, not a zero', async ({ page }) => {
  await open(page, () => ({ ...home, money: null, people: { ...home.people, payroll_to_pay_cents: null }, projects: { count: 1, latest: [{ ...home.projects.latest[0], money: null }] }, attention: { count: 0, items: [] } }), 'manager');
  await expect(page.getByText('Todo está al día.')).toBeVisible();
  await expect(page.getByText('Casa García')).toBeVisible();
  await expect(page.getByText(/\$\d/)).toHaveCount(0);
});
