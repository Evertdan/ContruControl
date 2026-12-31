import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const [digger, truck, project] = ['e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001'];
const machine = (id: string, name: string) => ({ type: 'equipment', id, operation: 'upsert', record: { id, name, status: 'active', meter_unit: 'hours', meter_value: '2500', project_id: project, archived_at: null, failures: [] } });

async function open(page: Page, path: string, changes = [machine(digger, 'Retroexcavadora'), machine(truck, 'Camioneta')]) {
  const phone = { isOffline: false, refuse: false, sent: [] as Record<string, unknown>[] };
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [project], limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes, next_cursor: 'c1', has_more: false, project_ids: [project], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON() as { operations: { id: string; payload: Record<string, unknown> }[] };
    phone.sent.push(...operations.map(({ payload }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id }) => (phone.refuse ? { id, status: 'rejected', error: { code: 'NOT_FOUND', message: 'No encontramos este equipo.' } } : { id, status: 'applied', record: { id: 'v1' } })) } });
  });
  await page.goto(path);
  return phone;
}

test('a failure is reported without a signal, and a serious one says that it stops the machine', async ({ page }) => {
  const phone = await open(page, `/equipos/falla?equipo=${digger}`);
  await page.getByRole('button', { name: 'Reportar falla' }).click();
  await expect(page.getByText('Elige el tipo de falla.')).toBeVisible();
  await page.getByLabel('Hidráulica').check();
  await page.getByLabel('Qué pasa').fill('Fuga en el sistema hidráulico');
  await page.getByRole('group', { name: '¿Puede seguir trabajando?' }).getByLabel('No', { exact: true }).check();
  await expect(page.getByText(/quedará fuera de servicio/)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  phone.isOffline = true;
  await page.getByRole('button', { name: 'Reportar falla' }).click();
  await expect(page.getByText('Guardado en este dispositivo. Se sube solo al volver la señal.')).toBeVisible();
});

test('with a signal it arrives with what was said', async ({ page }) => {
  const phone = await open(page, '/equipos/falla');
  await page.getByRole('combobox', { name: 'Equipo' }).selectOption('Camioneta');
  await page.getByLabel('Mecánica').check();
  await page.getByLabel('Qué pasa').fill('Pierde agua');
  await page.getByLabel('Con cuidado').check();
  await page.getByRole('button', { name: 'Reportar falla' }).click();
  await expect(page.getByText('La ficha del equipo ya se actualizó.')).toBeVisible();
  expect(phone.sent).toEqual([{ id: expect.any(String), type: 'failure', equipment_id: truck, failure_type: 'mechanical', severity: 'medium', description: 'Pierde agua', occurred_on: '2026-01-27' }]);
});

test('what the server refuses is said, and stays in the phone', async ({ page }) => {
  const phone = await open(page, `/equipos/falla?equipo=${digger}`);
  phone.refuse = true;
  await page.getByLabel('Otra').check();
  await page.getByLabel('Qué pasa').fill('No enciende');
  await page.getByLabel('Sí').check();
  await page.getByRole('button', { name: 'Reportar falla' }).click();
  await expect(page.getByText('El servidor no aceptó este registro')).toBeVisible();
});

test('without machines in their projects it says so', async ({ page }) => {
  await open(page, '/equipos/falla', []);
  await expect(page.getByText('No tienes equipos a cargo')).toBeVisible();
});

test('the options have no circle, and a phone sends from the bottom while a desktop can cancel', async ({ page, isMobile }) => {
  await open(page, `/equipos/falla?equipo=${digger}`);
  for (const name of ['Hidráulica', 'Con cuidado']) expect((await page.getByLabel(name).boundingBox())!.width).toBeLessThan(2);
  const top = async (name: string) => (await page.getByRole('group', { name: '¿Puede seguir trabajando?' }).getByText(name, { exact: true }).boundingBox())!.y;
  await expect(async () => expect(await top('No')).toBe(await top('Sí'))).toPass({ timeout: 20_000 });
  const send = (await page.getByRole('button', { name: 'Reportar falla' }).boundingBox())!;
  if (isMobile) expect(page.viewportSize()!.height - (send.y + send.height)).toBeLessThan(24);
  await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveCount(isMobile ? 0 : 1);
  if (!isMobile) await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', `/equipos/${digger}`);
});
