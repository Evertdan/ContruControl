import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const id = '30000000-0000-4000-8000-000000000001';
const jose = { id: '20000000-0000-4000-8000-000000000001', name: 'José Martínez', category: 'Oficial albañil', status: 'active', days: 12.5, daily_wage_cents: 400_00, paid_cents: 4_800_00 };
const tomas = { ...jose, id: '20000000-0000-4000-8000-000000000002', name: 'Tomás Vega', days: 3, paid_cents: 0 };
const ivan = { ...jose, id: '20000000-0000-4000-8000-000000000003', name: 'Iván Cruz', status: 'resting', days: 0 };
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id: rule }) => rule);

async function open(page: Page, role: string, crew: object) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [id], limits: {} } } }));
  await page.route(`**/api/projects/${id}`, (route) => route.fulfill({ json: { id, name: 'Casa García', status: 'active', client_name: 'Familia García', location: 'Pachuca' } }));
  await page.route('**/api/attendance?*', (route) => route.fulfill({ json: { employees: [{ employee_id: jose.id, saved: { day_fraction: '1' } }, { employee_id: tomas.id, saved: { day_fraction: '0' } }] } }));
  const sent: unknown[] = [];
  await page.route(`**/api/projects/${id}/employees`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: crew });
    sent.push(route.request().postDataJSON());
    return sent.length === 1 ? route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió esta obra. Revisa los datos actuales.' } } }) : route.fulfill({ json: crew });
  });
  await page.goto(`/proyectos/${id}/personal`);
  return sent;
}

test('the project says who came today, and its people are changed together', async ({ page }) => {
  const sent = await open(page, 'manager', { version: 5, employees: [jose, tomas], available: [ivan] });
  await expect(page.getByText('Hoy: 1 de 2 en obra. Falta Tomás Vega.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Personal', exact: true }).and(page.locator('[aria-current=page]')).filter({ visible: true })).toBeVisible();
  await expect(page.getByText('$400.00').first()).toBeVisible();
  for (const text of ['Total pagado', '$4,800.00', '$0.00']) await expect(page.getByText(text, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Cambiar personal' }).click();
  const dialog = page.getByRole('dialog', { name: 'Personal de la obra' });
  await dialog.getByLabel('Tomás Vega').uncheck();
  await dialog.getByLabel('Iván Cruz').check();
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByRole('button', { name: 'Ver los datos actuales' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent[1]).toEqual({ version: 5, employees: [jose.id, ivan.id] });
});

test('the desktop says whose the project is and changes its status', async ({ page, isMobile }) => {
  await open(page, 'manager', { version: 5, employees: [jose] });
  await expect(page.getByText('Familia García · Pachuca').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Asistencia', exact: true }).filter({ visible: true })).toHaveCount(1);
  if (isMobile) return;
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(page.getByRole('dialog', { name: 'Cambiar estado' })).toBeVisible();
});

test('a resident sees who works there, without wages nor changes', async ({ page }) => {
  const { daily_wage_cents: _, paid_cents: __, ...shown } = jose;
  await open(page, 'resident', { version: 5, employees: [shown] });
  await expect(page.getByRole('link', { name: 'José Martínez' })).toBeVisible();
  await expect(page.getByText(/Sueldo|Total pagado|\$/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Cambiar/ })).toHaveCount(0);
});

test('who rests because of a holiday is neither in the project nor missing', async ({ page }) => {
  await open(page, 'manager', { version: 5, employees: [jose, tomas, ivan] });
  await page.unroute('**/api/attendance?*');
  await page.route('**/api/attendance?*', (route) => route.fulfill({ json: { employees: [{ employee_id: jose.id, saved: { day_fraction: '1', is_holiday: true } }, { employee_id: tomas.id, saved: { day_fraction: '0', is_holiday: true } }, { employee_id: ivan.id, saved: { day_fraction: '0' } }] } }));
  await page.reload();
  await expect(page.getByText('Hoy: 1 de 3 en obra. Falta Iván Cruz.')).toBeVisible();
  for (const text of ['Festivo trabajado', 'Festivo', 'Falta']) await expect(page.getByText(text, { exact: true }).filter({ visible: true })).toHaveCount(1);
});
