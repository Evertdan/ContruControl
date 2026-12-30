import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const now = Date.now();
const event = (id: string, summary: string, changes: object = {}) => ({ id, at: new Date(now).toISOString(), author_id: 'maria', author: 'María Pérez', action: 'quote.create', entity_type: 'quote', entity_id: `record-${id}`, project_id: null, summary, ...changes });
const events = [event('1', 'Envió la cotización COT-2026-0001'), event('2', 'Cambió el estado de la obra', { entity_type: 'project', project_id: 'casa', author_id: 'roberto', author: null }), event('3', 'Creó un cliente', { entity_type: 'client', at: new Date(now - 3 * 86_400_000).toISOString() })];

async function open(page: Page, role = 'admin', path = '/ajustes/actividad') {
  const asked: string[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'roberto', profile: { name: 'Roberto López' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/settings/team', (route) => route.fulfill({ json: { items: [{ id: 'm1', user_id: 'roberto', name: 'Roberto López', email: 'r@ejemplo.test' }, { id: 'm2', user_id: 'maria', name: 'María Pérez', email: 'm@ejemplo.test' }, { id: 'm3', user_id: null, name: null, email: 'pendiente@ejemplo.test' }] } }));
  await page.route('**/api/projects?**', (route) => route.fulfill({ json: { data: [{ id: 'casa', name: 'Casa García' }], next_cursor: null } }));
  await page.route('**/api/audit?**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    const data = events.filter((one) => (!query.get('user_id') || one.author_id === query.get('user_id')) && (!query.get('project_id') || one.project_id === query.get('project_id')));
    return route.fulfill({ json: { data, next_cursor: null } });
  });
  await page.goto(path);
  return asked;
}

test('the activity says who did what, by day, and is filtered by person and project', async ({ page }) => {
  const asked = await open(page);
  await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Envió la cotización COT-2026-0001 María Pérez/ })).toHaveAttribute('href', '/cotizaciones/record-1');
  await expect(page.getByText(/Alguien del equipo · Casa García/)).toBeVisible();
  await expect(page.getByText(/^María Pérez · \d{2}:\d{2}$/).first()).toBeVisible(); // the same in every browser
  await expect(page.getByText('Creó un cliente')).toBeVisible();
  const row = page.getByRole('link', { name: /Envió la cotización/ });
  const [box, chevron] = await Promise.all([row.boundingBox(), row.locator('svg').boundingBox()]);
  expect(box!.x + box!.width - chevron!.x - chevron!.width, 'the arrow closes the row').toBeLessThan(24);
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await expect(page.getByLabel('Persona').getByRole('option')).toHaveText(['Todas', 'Solo yo', 'María Pérez']);
  await page.getByLabel('Persona').selectOption('Solo yo');
  await expect(page.getByText('Creó un cliente')).toHaveCount(0);
  await page.getByLabel('Obra').selectOption('Casa García');
  await expect(page.getByText('Cambió el estado de la obra')).toBeVisible();
  expect(asked.at(-1)).toBe('user_id=roberto&project_id=casa');
  await page.getByLabel('Persona').selectOption('María Pérez');
  await expect(page.getByText('No hay actividad con estos filtros')).toBeVisible();
});

test('it opens with the person chosen in the team, and who does not see the team can only choose themselves', async ({ page }) => {
  const asked = await open(page, 'admin', '/ajustes/actividad?persona=maria');
  await expect(page.getByLabel('Persona')).toHaveValue('maria');
  await expect(page.getByText('Creó un cliente')).toBeVisible();
  expect(asked[0]).toBe('user_id=maria');
  await page.unrouteAll();
  await open(page, 'resident');
  await expect(page.getByText('Creó un cliente')).toBeVisible();
  await expect(page.getByLabel('Persona').getByRole('option')).toHaveText(['Todas', 'Solo yo']);
});
