import { expect, type Page, test } from '@playwright/test';
import { legible as violations } from './legible';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const id = '60000000-0000-4000-8000-000000000001';
const entry = (last: number, kind: string, description: string, payload: object) => ({ id: `70000000-0000-4000-8000-00000000000${last}`, kind, description, payload, version: 1, author: 'Luis Hernández' });
const closed = {
  id, version: 3, project_id: garcia.id, type: 'daily', log_date: '2026-01-26', weather: 'rainy', workers_present: 6, status: 'closed', folio: 'BIT-2026-0012', closer: 'Luis Hernández', closed_at: '2026-01-27T00:05:00Z',
  entries: [entry(1, 'activity', 'Instalación eléctrica', { progress: '0.3', location: 'Planta baja', result: 'advanced' }), entry(2, 'activity', 'Colado de losa', { progress: null, location: null, result: 'suspended' }), entry(3, 'incident', 'Falla en bomba de agua', { type: 'technical', resolved: true, resolution: 'Equipo rentado' })],
  photos: [{ id: '80000000-0000-4000-8000-000000000001', status: 'ready' }, { id: '80000000-0000-4000-8000-000000000002', status: 'pending' }], notes: [] as object[],
};

async function open(page: Page, log: object) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [garcia.id], limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => route.fulfill({ json: { changes: [['project', garcia], ['daily_log', log]].map(([type, record]) => ({ type, id: (record as { id: string }).id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [garcia.id], is_first: true } }));
  await page.route('**/api/files/*', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="5" height="4"/>' }));
  await page.route(`**/api/daily-logs/${id}`, (route) => route.fulfill({ json: log }));
  await page.goto(`/bitacoras/${id}`);
}

test('a closed log is read whole, and a note clarifies it', async ({ page, isMobile }) => {
  const log = structuredClone(closed);
  const sent: { id: string; body: string }[] = [];
  await page.route('**/api/daily-logs/*/notes', (route) => {
    const note = route.request().postDataJSON();
    sent.push(note);
    if (!note.body) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa la nota.', fields: { body: 'Escribe al menos 3 letras.' } } } });
    log.notes.push({ ...note, author: 'Luis Hernández', created_at: '2026-01-27T14:10:00Z' });
    return route.fulfill({ status: 201, json: log });
  });
  await open(page, log);
  await expect(page.getByRole('heading', { name: 'Bitácora del 26 ene 2026' })).toBeVisible();
  await expect(page.getByText('Casa García · BIT-2026-0012').filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/^Cerrada por Luis Hernández, .*Ya no se puede cambiar, solo aclarar\.$/)).toBeVisible();
  for (const text of ['Lluvia', '6 personas', '30 %', 'Suspendido', 'Problema técnico · Resuelto · Equipo rentado']) await expect(page.getByText(text, { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Incidente', exact: true })).toBeVisible();
  const [day, activities] = await Promise.all(['El día', 'Actividades'].map(async (name) => (await page.getByRole('region', { name }).boundingBox())!));
  if (isMobile) expect(day!.y).toBeLessThan(activities!.y);
  else expect(day!.x).toBeGreaterThan(activities!.x + activities!.width);
  const photo = page.getByRole('img', { name: /del día/ });
  await expect(photo).toHaveCount(1);
  await expect(photo).toHaveAttribute('src', `/api/files/${closed.photos[0]!.id}?size=thumbnail`);
  await expect(page.getByRole('link', { name: 'Foto 1 del día' })).toHaveAttribute('href', `/api/files/${closed.photos[0]!.id}`);
  await expect(page.getByRole('link', { name: 'Descargar foto 1' })).toHaveAttribute('href', `/api/files/${closed.photos[0]!.id}?download=true`);
  await expect(page.getByRole('link', { name: 'Seguir escribiendo' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Agregar nota aclaratoria' }).filter({ visible: true }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await expect(sheet.getByText('Escribe al menos 3 letras.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await sheet.getByLabel('Nota').fill('El equipo llegó a las 11:30.');
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await expect(page.getByRole('region', { name: 'Notas aclaratorias' }).getByText('El equipo llegó a las 11:30.')).toBeVisible();
  expect(sent[1]!.id).toBe(sent[0]!.id);
  expect(await violations(page)).toEqual([]);
});

test('an open log goes back to its capture, also when it is of another day', async ({ page }) => {
  await open(page, { ...closed, status: 'draft', type: 'weekly', folio: null, closer: null, closed_at: null });
  await page.getByRole('link', { name: 'Seguir escribiendo' }).filter({ visible: true }).click();
  await expect(page.getByLabel('Tipo de bitácora')).toHaveValue('weekly');
  await expect(page.getByLabel('Fecha')).toHaveValue('2026-01-26');
  await expect(page.getByText('Instalación eléctrica')).toBeVisible();
});

test('the PDF is prepared, and then it is shared or downloaded', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    const shared: string[] = [];
    Object.assign(window, { shared });
    Object.assign(navigator, { canShare: () => true, share: async ({ files }: { files: File[] }) => { shared.push(files[0]!.name); } });
  });
  let tries = 0;
  await page.route('**/api/daily-logs/*/pdf', (route) => {
    tries += 1;
    return tries === 1 ? route.fulfill({ status: 500, json: {} }) : tries === 2 ? route.fulfill({ status: 202, json: {} }) : route.fulfill({ json: { url: '/listo.pdf' } });
  });
  await page.route('**/listo.pdf', (route) => route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7' }));
  await open(page, closed);
  const ask = page.getByRole('button', { name: /^(Bitácora en PDF|Descargar PDF)$/ });
  await expect(ask).toHaveCount(1);
  await expect(ask).toHaveText(isMobile ? 'Bitácora en PDF' : 'Descargar PDF');
  await ask.click();
  const sheet = page.getByRole('dialog', { name: 'Bitácora en PDF' });
  await expect(sheet.getByText('No pudimos preparar el PDF.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Reintentar' }).click();
  await expect(sheet.getByRole('link', { name: 'Descargar' })).toHaveAttribute('href', '/listo.pdf');
  expect(await violations(page)).toEqual([]);
  if (!isMobile) return;
  await sheet.getByRole('button', { name: 'Compartir' }).click();
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['BIT-2026-0012 2026-01-26.pdf']);
});
