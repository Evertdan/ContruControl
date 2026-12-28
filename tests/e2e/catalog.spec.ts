import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const slab = { id: '20000000-0000-4000-8000-000000000001', name: 'Firme de concreto 10 cm', category: 'Cimentación', unit: 'm²', cost_cents: 285_00, version: 3, archived_at: null, updated_at: '2026-01-20T16:00:00Z' };
const wall = { ...slab, id: '20000000-0000-4000-8000-000000000002', name: 'Muro de block 15 cm', category: 'Albañilería', cost_cents: 1_420_50 };

async function open(page: Page, answer: (query: URLSearchParams) => object[], role = 'manager') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route(/\/api\/concepts\?/, (route) => route.fulfill({ json: { data: answer(new URL(route.request().url()).searchParams), next_cursor: null } }));
  await page.goto('/cotizaciones/catalogo');
}
const seen = (page: Page, text: string) => page.getByText(text).filter({ visible: true });
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('the catalog shows each cost, and finds a concept', async ({ page, isMobile }) => {
  await open(page, (query) => [slab, wall].filter(({ name }) => name.includes(query.get('q') ?? '')).filter(() => !query.get('archived')));
  await expect(seen(page, 'Firme de concreto 10 cm')).toBeVisible();
  await expect(seen(page, '$1,420.50')).toBeVisible();
  if (!isMobile) await expect(page.getByRole('cell', { name: '20 ene 2026' }).first()).toBeVisible();
  if (isMobile) {
    // The costs line up at the right, whatever the length of each name.
    const rights = await page.getByRole('list', { name: 'Conceptos' }).locator('strong').evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().right)));
    expect(new Set(rights).size).toBe(1);
  }
  expect(await violations(page)).toEqual([]);
  await page.getByRole('searchbox').fill('Muro');
  await expect(seen(page, 'Firme de concreto 10 cm')).toHaveCount(0);
  await page.getByRole('searchbox').fill('nada');
  await expect(page.getByText('Ningún concepto coincide')).toBeVisible();
  await page.getByRole('searchbox').fill('');
  await page.getByLabel('Ver los archivados').check();
  await expect(page.getByText('No hay conceptos archivados')).toBeVisible();
});

test('a concept is added, edited and archived, with its cost in cents', async ({ page }) => {
  let list = [slab];
  await open(page, () => list);
  const sent: object[] = [];
  await page.route('**/api/concepts', (route) => { sent.push(route.request().postDataJSON()); list = [slab, wall]; return route.fulfill({ status: 201, json: wall }); });
  await page.route(`**/api/concepts/${slab.id}`, (route) => { 
    sent.push(route.request().postDataJSON());
    if (sent.length === 2) return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió este concepto. Revisa los datos actuales.' } } });
    list = [{ ...slab, cost_cents: 310_00, version: 5 }, wall];
    return route.fulfill({ json: list[0] });
  });
  await page.route(`**/api/concepts/${slab.id}/archive`, (route) => { list = [wall]; return route.fulfill({ json: slab }); });

  await page.getByRole('button', { name: /^(Agregar|Nuevo) concepto$/ }).filter({ visible: true }).click();
  await page.getByLabel('Concepto', { exact: true }).fill('Muro de block 15 cm');
  await page.getByLabel('Partida', { exact: true }).fill('Albañilería');
  await page.getByLabel('Unidad').fill('m²');
  await page.getByLabel('Costo unitario').fill('mil');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByLabel('Costo unitario')).toHaveAccessibleDescription(/con números/);
  expect(sent).toEqual([]);
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Costo unitario').fill('1,420.50');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Agregamos Muro de block 15 cm al catálogo.')).toBeVisible();
  expect(sent[0]).toMatchObject({ name: 'Muro de block 15 cm', category: 'Albañilería', unit: 'm²', cost_cents: 1_420_50 });

  await page.getByRole('button', { name: slab.name }).filter({ visible: true }).click();
  await expect(page.getByLabel('Costo unitario')).toHaveValue('285.00');
  await page.getByLabel('Costo unitario').fill('300');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Alguien cambió este concepto.')).toBeVisible();
  expect(sent[1]).toMatchObject({ cost_cents: 300_00, version: 3 });
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await page.getByRole('button', { name: slab.name }).filter({ visible: true }).click();
  await page.getByLabel('Costo unitario').fill('310');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Guardamos los cambios de Firme de concreto 10 cm.')).toBeVisible();
  await expect(seen(page, '$310.00')).toBeVisible();
  await page.getByRole('button', { name: slab.name }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Archivar concepto' }).click();
  await expect(seen(page, 'Archivamos Firme de concreto 10 cm.')).toBeVisible();
  await expect(page.getByRole('button', { name: slab.name })).toHaveCount(0);
});

test('who only reads the catalog cannot change it', async ({ page }) => {
  await open(page, () => [slab], 'accountant');
  await expect(seen(page, slab.name)).toBeVisible();
  await expect(page.getByRole('button', { name: /concepto|Firme/ })).toHaveCount(0);
});

test('an archived concept goes back to the catalog', async ({ page }) => {
  let isArchived = true;
  await open(page, (query) => ((query.get('archived') === 'true') === isArchived ? [{ ...slab, archived_at: isArchived ? '2026-01-21T00:00:00Z' : null }] : []));
  await page.route(`**/api/concepts/${slab.id}/unarchive`, (route) => { isArchived = false; return route.fulfill({ json: slab }); });
  await page.getByLabel('Ver los archivados').check();
  await page.getByRole('button', { name: slab.name }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Restaurar concepto' }).click();
  await expect(seen(page, 'Firme de concreto 10 cm está otra vez en el catálogo.')).toBeVisible();
  await expect(page.getByText('No hay conceptos archivados')).toBeVisible();
});

test('a file is reviewed before importing it, and says what is wrong in each row', async ({ page }) => {
  let list = [slab];
  await open(page, () => list);
  const sent: string[] = [];
  let isWrong = true;
  await page.route('**/api/concepts/import*', (route) => {
    const isCheck = new URL(route.request().url()).searchParams.get('dry_run') === 'true';
    sent.push(`${isCheck ? 'check' : 'import'} ${route.request().postData()}`);
    if (isWrong) { isWrong = false; return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Falta la columna costo.', fields: { file: 'Falta la columna costo.' } } } }); }
    if (!isCheck) list = [slab, wall];
    return route.fulfill({ json: { rows: 48, valid: 46, imported: isCheck ? 0 : 46, problems: [{ row: 14, name: 'Pintura vinílica', cost: '', problem: 'Sin costo' }, { row: 31, name: wall.name, cost: '$435.00', problem: 'Ya existe' }] } });
  });
  await page.getByRole('button', { name: 'Importar Excel' }).click();
  await expect(page.getByRole('button', { name: 'Revisar' })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Descargar plantilla de ejemplo' })).toHaveAttribute('href', '/plantillas/conceptos.csv');
  expect(await violations(page)).toEqual([]);
  const choose = (body: string) => page.locator('input[type=file]').setInputFiles({ name: 'catalogo.csv', mimeType: 'text/csv', buffer: Buffer.from(body) });
  await choose('primero');
  await page.getByRole('button', { name: 'Revisar' }).click();
  await expect(page.getByText('Falta la columna costo.')).toBeVisible();
  await choose('segundo');
  await expect(page.getByText('Falta la columna costo.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Revisar' }).click();
  await expect(page.getByText('2 de 48 filas necesitan revisión.')).toBeVisible();
  await expect(page.getByText('Sin costo')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Importar 46' }).click();
  await expect(page.getByText('Importamos 46 conceptos. Quedaron 2 filas sin importar.')).toBeVisible();
  await expect(seen(page, wall.name)).toBeVisible();
  expect(sent).toEqual(['check primero', 'check segundo', 'import segundo']);
});
