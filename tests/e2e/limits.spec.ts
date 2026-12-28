import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const company = { name: 'Constructora de Prueba', tax_rate: '0.16', auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00, logo_file_id: 'logo', version: 4 };
async function open(page: Page, role: string) {
  const saved = { company };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'yo', profile: { name: 'Roberto' }, organization: { id: 'a', name: company.name, role, project_ids: [], limits: company } } }));
  await page.route('**/api/settings/organization', (route) => route.fulfill({ json: saved.company }));
  await page.goto('/ajustes/limites');
  return saved;
}
const save = (page: Page) => page.getByRole('button', { name: 'Guardar límites' }).filter({ visible: true }).click();

test('an Admin changes the limits, sees the result and learns what is wrong', async ({ page }) => {
  const saved = await open(page, 'admin');
  await expect(page.getByText('Más de $20,000.00')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByLabel('Sin autorización, hasta').fill('mucho');
  await save(page);
  await expect(page.getByText('Escribe un monto, por ejemplo 2,000.00.')).toBeVisible();
  await page.getByLabel('Sin autorización, hasta').fill('3,500');
  await expect(page.getByText('Hasta $3,500.00')).toBeVisible();
  let asked: unknown;
  await page.route('**/api/settings/organization', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    asked = route.request().postDataJSON();
    saved.company = { ...company, auto_approve_limit_cents: 3_500_00, version: 5 };
    return route.fulfill({ json: saved.company });
  });
  await save(page);
  await expect(page.getByText('Guardamos los límites.')).toBeVisible();
  const { logo_file_id: _, ...sent } = company;
  expect(asked).toEqual({ ...sent, auto_approve_limit_cents: 3_500_00 });
});

test('who does not own the company only reads them', async ({ page }) => {
  await open(page, 'manager');
  await expect(page.getByText('Solo un Admin puede cambiar estos límites.')).toBeVisible();
  await expect(page.getByLabel('Sin autorización, hasta')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Guardar límites' })).toHaveCount(0);
});
