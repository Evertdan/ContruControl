import { expect, type Page, test } from '@playwright/test';

const project = 'b0000000-0000-4000-8000-000000000001';
const digger = { type: 'equipment', id: 'e0000000-0000-4000-8000-000000000001', operation: 'upsert', record: { id: 'e0000000-0000-4000-8000-000000000001', name: 'Retroexcavadora', status: 'active', meter_unit: 'hours', meter_value: '2500', project_id: project, archived_at: null, failures: [] } };
const work = { type: 'project', id: project, operation: 'upsert', record: { id: project, name: 'Casa García', status: 'active' } };

// It already is the 30th on this phone, and still the 29th in the company.
test.use({ timezoneId: 'UTC' });
async function open(page: Page, path: string, timezone?: string) {
  await page.clock.setFixedTime(new Date('2026-12-30T01:26:00Z'));
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'No existe.' } } }));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [project], read_only_since: null, limits: {}, ...(timezone && { timezone }) } } }));
  await page.route('**/api/sync/pull**', (route) => route.fulfill({ json: { changes: [work, digger], next_cursor: 'c1', has_more: false, project_ids: [project], is_first: true } }));
  await page.goto(path);
}

for (const path of ['/finanzas/gasto', `/equipos/falla?equipo=${digger.id}`]) {
  test(`${path} proposes the day of the company, and not the one of the phone`, async ({ page }) => {
    await open(page, path, 'America/Mexico_City');
    await expect(page.getByLabel('Fecha')).toHaveValue('2026-12-29');
    await expect(page.getByLabel('Fecha')).toHaveAttribute('max', '2026-12-29');
  });
}

test('a phone that does not know yet the zone of its company uses its own', async ({ page }) => {
  await open(page, `/equipos/falla?equipo=${digger.id}`);
  await expect(page.getByLabel('Fecha')).toHaveValue('2026-12-30');
});
