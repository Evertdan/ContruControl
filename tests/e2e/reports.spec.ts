import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const report = {
  from: '2026-01-01', to: '2026-01-31', cash_in_cents: 485_000_00, cash_out_cents: 312_000_00, flow_cents: 173_000_00, advances_cents: 200_000_00,
  collected: [{ category: 'estimate', total_cents: 280_000_00 }, { category: 'advance', total_cents: 200_000_00 }, { category: 'other', total_cents: 5_000_00 }],
  spent: [{ category: 'materials', total_cents: 165_000_00 }, { category: 'labor', total_cents: 147_000_00 }],
  projects: [{ id: 'p1', name: 'Casa García', contract_cents: 531_250_00, cost_cents: 425_000_00, estimated_profit_cents: 106_250_00, margin: '0.2000' }],
};

async function open(page: Page, path: string, role = 'accountant') {
  const asked: Record<string, string>[] = [];
  const printed: unknown[] = [];
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'p1', name: 'Casa García' }], next_cursor: null } }));
  await page.route('**/api/reports/flow?*', (route) => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    asked.push(query);
    return route.fulfill({ json: query.from === '2025-12-01' ? { ...report, cash_in_cents: 0, cash_out_cents: 0, flow_cents: 0, advances_cents: 0, collected: [], spent: [] } : report });
  });
  await page.route('**/api/reports', (route) => { printed.push(route.request().postDataJSON()); return route.fulfill({ json: { url: '/brand/app-icon-192.png' } }); });
  await page.goto(path);
  return { asked, printed };
}

test('the flow says where the money came from and went, and never calls it profit', async ({ page }) => {
  const { asked, printed } = await open(page, '/reportes');
  await page.getByRole('link', { name: /Flujo del periodo/ }).click();
  await expect(page.getByText('$173,000.00')).toBeVisible();
  await expect(page.getByText('No es utilidad', { exact: true })).toBeVisible();
  await expect(page.getByText(/Incluye \$200,000.00 de anticipos/)).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Materiales' })).toHaveAttribute('aria-valuetext', '53%');
  await expect(page.getByText('20.0%').filter({ visible: true })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await expect.poll(() => asked.at(-1)).toEqual({ from: '2026-01-01', to: '2026-01-31', project_id: 'p1' });
  await page.getByRole('button', { name: 'Compartir PDF' }).filter({ visible: true }).click();
  await expect(page.getByText('El PDF está listo.')).toBeVisible();
  expect(printed).toEqual([{ kind: 'flow', from: '2026-01-01', to: '2026-01-31', project_id: 'p1' }]);
});

test('a period without movements says it, and keeps the result of each project', async ({ page }) => {
  await open(page, '/reportes/flujo');
  await page.getByRole('button', { name: 'Elegir periodo' }).click();
  await page.getByLabel('Mes anterior').check();
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('No hay movimientos en este periodo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Casa García' }).filter({ visible: true })).toHaveAttribute('href', '/proyectos/p1');
});

test('who does not see costs has no reports', async ({ page }) => {
  await open(page, '/reportes/flujo', 'resident');
  await expect(page.getByText('$173,000.00')).toHaveCount(0);
});
