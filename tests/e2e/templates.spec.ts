import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const wall = { id: '20000000-0000-4000-8000-000000000001', name: 'Muro de block', category: 'Albañilería', unit: 'm²', cost_cents: 420_00, version: 1, archived_at: null, updated_at: '2026-01-20T16:00:00Z' };
const slab = { ...wall, id: '20000000-0000-4000-8000-000000000002', name: 'Losa de concreto', category: 'Estructura', cost_cents: 1_150_00 };
const { id: concept_id, name, category, unit, cost_cents } = wall;
const house = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa residencial', description: 'De uno o dos niveles', version: 4, archived_at: null as string | null, items: [{ concept_id, name, category, unit, cost_cents, fixed_quantity: '0', per_m2: '2.4', per_level: '3' }] };

async function enter(page: Page, role = 'manager') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(/\/api\/concepts\?/, (route) => route.fulfill({ json: { data: [slab, wall], next_cursor: null } }));
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);
const seen = (page: Page, role: 'button' | 'link', label: string) => page.getByRole(role, { name: label }).filter({ visible: true });

test('a template is created with concepts of the catalog and its rules', async ({ page }) => {
  await enter(page);
  const sent: { id: string }[] = [];
  await page.route(/\/api\/quote-templates(\?.*)?$/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: [], next_cursor: null } });
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la plantilla.', fields: { 'items.0.per_m2': 'Escribe un número de hasta 6 decimales.' } } } });
    return route.fulfill({ status: 201, json: house });
  });
  await page.route(`**/api/quote-templates/${house.id}`, (route) => route.fulfill({ json: house }));
  await page.goto('/cotizaciones/catalogo');
  await page.getByRole('link', { name: 'Plantillas' }).click();
  await expect(page.getByText('Aún no tienes plantillas')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await seen(page, 'link', 'Crear plantilla').click();
  await page.getByLabel('Nombre').fill('Casa residencial');
  await page.getByRole('button', { name: 'Agregar concepto' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Muro de block' }).click();
  await page.getByLabel('Por m² de obra').fill('dos');
  await page.getByLabel('Por nivel').fill('3');
  const [card, input] = await Promise.all([page.getByRole('group', { name: 'Muro de block' }).boundingBox(), page.getByLabel('Por nivel').boundingBox()]);
  expect(card!.x + card!.width - input!.x - input!.width, 'the fields stay away from the edge').toBeGreaterThanOrEqual(12);
  await seen(page, 'button', 'Guardar plantilla').click();
  await expect(page.getByLabel('Por m² de obra')).toHaveAccessibleDescription(/6 decimales/);
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Agregar concepto' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Losa de concreto' })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Muro de block' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByLabel('Por m² de obra').fill('2,4');
  await seen(page, 'button', 'Guardar plantilla').click();
  await expect(page).toHaveURL(`/cotizaciones/plantillas/${house.id}`);
  expect(sent[1]).toEqual({ id: sent[0]!.id, name: 'Casa residencial', description: '', items: [{ concept_id, fixed_quantity: '0', per_m2: '2.4', per_level: '3' }] });
});

test('a template is read, edited, archived and restored', async ({ page }) => {
  await enter(page);
  let one = house;
  const sent: object[] = [];
  await page.route(`**/api/quote-templates/${house.id}`, (route) => {
    if (route.request().method() === 'PATCH') { sent.push(route.request().postDataJSON()); one = { ...one, name: 'Casa de interés social', items: [] }; }
    return route.fulfill({ json: one });
  });
  await page.route(`**/api/quote-templates/${house.id}/*`, (route) => { one = { ...one, archived_at: route.request().url().endsWith('/archive') ? '2026-01-10T00:00:00Z' : null }; return route.fulfill({ json: one }); });
  await page.goto(`/cotizaciones/plantillas/${house.id}`);
  await expect(page.getByText('2.4 por m² + 3 por nivel (m²)')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('link', { name: 'Editar plantilla' }).click();
  await expect(page.getByLabel('Por m² de obra')).toHaveValue('2.4');
  await page.getByLabel('Nombre').fill('Casa de interés social');
  await page.getByRole('button', { name: 'Quitar Muro de block' }).click();
  await seen(page, 'button', 'Guardar plantilla').click();
  await expect(page.getByRole('heading', { name: 'Casa de interés social' })).toBeVisible();
  expect(sent).toEqual([{ version: 4, name: 'Casa de interés social', description: 'De uno o dos niveles', items: [] }]);
  await page.getByRole('button', { name: 'Archivar' }).click();
  await expect(page.getByText('Esta plantilla está archivada.')).toBeVisible();
  await page.getByRole('button', { name: 'Restaurar' }).click();
  await expect(page.getByRole('link', { name: 'Editar plantilla' })).toBeVisible();
});

test('who only reads the templates cannot change them', async ({ page }) => {
  await enter(page, 'accountant');
  await page.route(`**/api/quote-templates/${house.id}`, (route) => route.fulfill({ json: house }));
  await page.goto(`/cotizaciones/plantillas/${house.id}`);
  await expect(page.getByText('Muro de block')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar plantilla' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Archivar' })).toHaveCount(0);
});
