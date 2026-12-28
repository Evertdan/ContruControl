import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const garcia = { id: '10000000-0000-4000-8000-000000000001', name: 'Familia García', contact_name: 'Juan García', phone: '7715550101', version: 1 };
const lopez = { ...garcia, id: '10000000-0000-4000-8000-000000000002', name: 'Familia López', contact_name: 'Eva López' };
const house = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa residencial' };

async function open(page: Page, path = '/cotizaciones/nueva') {
  const clients = [garcia];
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'manager', project_ids: [], limits: {} } } }));
  await page.route(/\/api\/clients(\?.*)?$/, (route) => {
    if (route.request().method() === 'POST') { clients.unshift(lopez); return route.fulfill({ status: 201, json: lopez }); }
    return route.fulfill({ json: { data: clients, next_cursor: null } });
  });
  await page.route(`**/api/clients/${garcia.id}`, (route) => route.fulfill({ json: garcia }));
  await page.route(/\/api\/quote-templates\?/, (route) => route.fulfill({ json: { data: [house], next_cursor: null } }));
  await page.route(`**/api/quote-templates/${house.id}`, (route) => route.fulfill({ json: { ...house, items: [] } }));
  await page.goto(path);
}
const press = (page: Page, name: string) => page.getByRole('button', { name }).filter({ visible: true }).click();
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('a new client is added without leaving the quote, and the draft is saved once', async ({ page, isMobile }) => {
  await open(page);
  const sent: { method: string; body: Record<string, unknown> }[] = [];
  await page.route(/\/api\/quotes(\/.*)?$/, (route) => {
    sent.push({ method: route.request().method(), body: route.request().postDataJSON() });
    if (sent.length === 1) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la cotización.', fields: { project_name: 'Escribe este dato.' } } } });
    return route.fulfill({ status: 201, json: { version: sent.length } });
  });
  await expect(page.getByRole('button', { name: /Familia García/ })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  if (isMobile) {
    await expect(page.locator('[aria-current=step]')).toHaveText('1. Cliente');
    await press(page, 'Continuar');
    await expect(page.getByText('Elige un cliente o agrégalo.')).toBeVisible();
  }
  await press(page, 'Agregar cliente nuevo');
  await page.getByLabel('Nombre o razón social').fill('Familia López');
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('button', { name: /Familia López/ })).toHaveAttribute('aria-pressed', 'true');
  if (isMobile) {
    await press(page, 'Continuar');
    await expect(page.locator('[aria-current=step]')).toHaveText('2. Obra');
    await expect(page.getByLabel('Busca un cliente')).toBeHidden();
  }
  await page.getByLabel('Tipo de obra').selectOption('Casa residencial');
  await page.getByRole('textbox', { name: 'Superficie' }).fill('1,200.5');
  await press(page, 'Sumar superficie');
  await press(page, 'Sumar niveles');
  expect(await violations(page)).toEqual([]);
  await press(page, 'Guardar borrador');
  await expect(page.getByLabel('Nombre de la obra')).toHaveAccessibleDescription(/Escribe este dato/);
  await page.getByLabel('Nombre de la obra').fill('Casa López');
  await press(page, 'Guardar borrador');
  await expect(page.getByText('Guardamos el borrador.')).toBeVisible();
  await press(page, 'Guardar borrador');
  await expect.poll(() => sent.map(({ method }) => method)).toEqual(['POST', 'POST', 'PATCH']);
  expect(sent[1]!.body).toMatchObject({ id: sent[0]!.body.id, client_id: lopez.id, project_name: 'Casa López', surface_m2: '1210.5', levels: 2 });
  expect(sent[2]!.body).toMatchObject({ version: 2 });
});

test('from a client or a template, it arrives already chosen', async ({ page, isMobile }) => {
  await open(page, `/cotizaciones/nueva?cliente=${garcia.id}&plantilla=${house.id}`);
  if (isMobile) await expect(page.locator('[aria-current=step]')).toHaveText('2. Obra');
  await expect(page.getByLabel('Tipo de obra')).toHaveValue(house.id);
  await expect(page.getByText('Familia García').filter({ visible: true }).first()).toBeVisible();
  if (isMobile) await press(page, 'Anterior');
  await expect(page.getByRole('button', { name: /Familia García/ })).toHaveAttribute('aria-pressed', 'true');
});
