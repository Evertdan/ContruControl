import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const plans = [
  { id: 'independent', name: 'Independiente', about: 'Para quien empieza a ordenar su obra.', price_cents: 399_00, users: 2, projects: 4 }, { id: 'builder', name: 'Constructora', about: 'Para varias obras y equipo en campo.', price_cents: 1_199_00, users: 10, projects: 15 },
  { id: 'company', name: 'Empresa', about: 'Para constructoras con más personal.', price_cents: 2_999_00, users: 30, projects: null },
];
const trial = { plan: 'trial', status: 'trialing', trial_days_left: 18, read_only_since: null, grace_ends_at: null, current_period_ends_at: null, limits: { users: 10, projects: 15 }, usage: { users: 3, projects: 4 }, plans };

async function open(page: Page, subscription: object, role = 'admin') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/settings/subscription', (route) => route.fulfill({ json: subscription }));
  await page.goto('/ajustes/plan');
}

test('a trial says what is left, what is used and the three plans', async ({ page, isMobile }) => {
  await open(page, trial);
  await expect(page.getByText('Te quedan 18 días de prueba. No se cobra nada hasta que elijas un plan.')).toBeVisible();
  await expect(page.getByText('3 de 10')).toBeVisible();
  await expect(page.getByText('4 de 15')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Constructora' }).filter({ hasText: '$1,199 al mes + IVA' })).toContainText('Tu prueba');
  await expect(page.getByText('$2,999 al mes + IVA')).toBeVisible();
  await expect(page.getByText('Aún no hay pagos. Aquí verás tus facturas.')).toBeVisible({ visible: !isMobile });
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
});

test('without a plan it says that everything can still be read', async ({ page }) => {
  await open(page, { ...trial, status: 'read_only', trial_days_left: null, read_only_since: '2026-01-10T18:00:00Z' });
  await expect(page.getByText(/solo lectura desde el 10 ene/)).toBeVisible();
});

test('a resident does not enter', async ({ page }) => {
  await open(page, trial, 'resident');
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
});
