import { expect, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

const usual = { monday_hours: '8', tuesday_hours: '8', wednesday_hours: '8', thursday_hours: '8', friday_hours: '8', saturday_hours: '6', sunday_hours: '0', wage_includes_rest: null as boolean | null, wage_zone: 'general', version: 4 };
const limits = { limit: { hours: 46, year: 2027 }, next_limit: null as object | null };
const address = '**/api/settings/work-week';
async function open(page: Page, role = 'admin', more = {}, path = '/ajustes/jornada') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'yo', profile: { name: 'Roberto' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(address, (route) => route.fulfill({ json: { ...usual, ...limits, ...more } }));
  await page.goto(path);
}
const save = (page: Page) => page.getByRole('button', { name: 'Guardar jornada' }).filter({ visible: true }).click();

test('an Admin arrives from the index, sees the total while typing and saves', async ({ page }) => {
  await open(page, 'admin', {}, '/ajustes');
  await page.getByRole('link', { name: /Jornada y descanso/ }).click();
  await expect(page).toHaveURL('/ajustes/jornada');
  await expect(page.getByText('46 de 46 horas')).toBeVisible();
  await expect(page.getByText('La prenómina todavía no usa estos datos.')).toHaveCount(0);
  const [yes, no] = ['Sí', 'No'].map((name) => page.getByRole('radio', { name, exact: true }));
  await expect(yes!).not.toBeChecked();
  await expect(no!).not.toBeChecked();
  await expect(page.getByText('Todavía no contestas esta pregunta.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Lunes').fill('9.5');
  await expect(page.getByText('47.5 de 46 horas')).toBeVisible();
  await expect(page.getByText('Pasa del máximo de 2027: no se puede guardar.')).toBeVisible();
  await page.getByLabel('Lunes').fill('7,5');
  await expect(page.getByText('45.5 de 46 horas')).toBeVisible();
  await page.getByText('No', { exact: true }).click();
  await page.getByText('Frontera norte', { exact: true }).click();
  expect(await violations(page)).toEqual([]);
  const changed = { monday_hours: '7.5', wage_includes_rest: false, wage_zone: 'border' };
  await page.route(address, (route) => route.fulfill({ json: { ...usual, ...limits, ...changed, version: 5 } }));
  const sent = page.waitForRequest((request) => request.method() === 'PATCH');
  await save(page);
  const saved = page.getByRole('status').filter({ hasText: 'Guardamos la jornada y el descanso.' });
  await expect(saved).toBeVisible();
  const [notice, form] = [(await saved.boundingBox())!, (await page.getByRole('group', { name: 'Jornada y descanso' }).boundingBox())!];
  expect([notice.x, notice.width]).toEqual([form.x, form.width]);
  expect((await sent).postDataJSON()).toEqual({ ...usual, ...changed });
  await expect(page.getByText('Todavía no contestas esta pregunta.')).toHaveCount(0);
});

test('what is refused is told without losing what was written', async ({ page }) => {
  await open(page);
  let answer: { status: number; json: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa la jornada.', fields: { monday_hours: 'Escribe de 0 a 24 horas, con hasta 2 decimales.' } } } };
  await page.getByLabel('Lunes').fill('25');
  await page.route(address, (route) => (route.request().method() === 'PATCH' ? route.fulfill(answer) : route.fulfill({ json: { ...usual, ...limits, monday_hours: '5', version: 5 } })));
  await save(page);
  await expect(page.getByLabel('Lunes')).toHaveAccessibleDescription(/de 0 a 24 horas/);
  await expect(page.getByLabel('Lunes')).toHaveValue('25');
  answer = { status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió estos datos. Revisa los actuales.' } } };
  await save(page);
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByLabel('Lunes')).toHaveValue('5');
  await page.getByLabel('Lunes').fill('6');
  await page.unroute(address); // a simulated answer also arrives without a signal
  await page.context().setOffline(true);
  await save(page);
  await expect(page.getByText('Sin conexión. Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await expect(page.getByLabel('Lunes')).toHaveValue('6');
});

test('a lower maximum is announced, a manager only reads, and a failure can be tried again', async ({ page }) => {
  await open(page, 'manager', { next_limit: { hours: 44, starts_on: '2028-01-01' } });
  await expect(page.getByText('Desde el 1 ene 2028, el máximo baja a 44 horas por semana.')).toBeVisible();
  await expect(page.getByText('Solo un Admin puede cambiar estos datos.')).toBeVisible();
  await expect(page.getByLabel('Lunes')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Guardar jornada' })).toHaveCount(0);
  await page.route(address, (route) => route.abort());
  await page.reload();
  await expect(page.getByText('Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await page.route(address, (route) => route.fulfill({ json: { ...usual, ...limits } }));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByLabel('Lunes')).toHaveValue('8');
});
