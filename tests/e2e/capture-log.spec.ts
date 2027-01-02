import { expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { legible as violations } from './legible';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
const today = '2026-01-27';
const attendance = (last: number, day_fraction: string) => ({ id: `50000000-0000-4000-8000-00000000000${last}`, project_id: garcia.id, work_date: today, employee_id: `20000000-0000-4000-8000-00000000000${last}`, name: `Persona ${last}`, category: 'Ayudante', pays_overtime: false, version: 1, is_paid: false, day_fraction, overtime_hours: '0', entry_time: null, exit_time: null, budget_category_id: null });
const saved = { id: '60000000-0000-4000-8000-000000000001', version: 3, project_id: garcia.id, type: 'daily', log_date: today, weather: 'cloudy', workers_present: 4, status: 'draft', entries: [{ id: '70000000-0000-4000-8000-000000000001', kind: 'activity', description: 'Colado de zapatas', payload: { progress: '0.5', location: 'Eje A', result: 'advanced' }, version: 2, author: 'María Ruiz' }] };
const save = (page: Page) => page.getByRole('button', { name: 'Guardar', exact: true }).filter({ visible: true }).click();
type Sent = { version: number | null; weather: string | null; workers_present: number | null; type: string; entries: { description: string; version: number | null; payload: object }[]; removed: object[] };

async function open(page: Page, logs: object[] = [], timezone?: string) {
  await page.clock.setFixedTime(new Date(`${today}T18:00:00Z`));
  const phone = { isOffline: false, sent: [] as Sent[], conflict: undefined as object | undefined, isClosed: false };
  const records = [['project', garcia], ['attendance', attendance(1, '1')], ['attendance', attendance(2, '0.5')], ['attendance', attendance(3, '0')], ...logs.map((one) => ['daily_log', one])] as [string, { id: string }][];
  const accept = ({ type, payload }: { type: string; payload: Sent & { id: string; removed: { id: string }[] } }) => {
    const found = records.find(([kind, { id }]) => kind === 'daily_log' && id === payload.id);
    const log = found?.[1] as typeof saved | undefined;
    if (type === 'daily_log.close' && log) found![1] = { ...log, status: 'closed' } as typeof saved;
    if (type !== 'daily_log.upsert') return;
    const { weather, workers_present, entries, removed, version: _, ...rest } = payload;
    const gone = new Set([...removed, ...(entries as unknown as { id: string }[])].map(({ id }) => id));
    const next = { status: 'draft', ...log, ...rest, version: 1, weather: weather ?? log?.weather, workers_present: workers_present ?? log?.workers_present ?? 0, entries: [...(log?.entries ?? []).filter(({ id }) => !gone.has(id)), ...entries.map((one) => ({ ...one, version: 1 }))] };
    if (found) found[1] = next; else records.push(['daily_log', next]);
  };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'resident', project_ids: [garcia.id], timezone, limits: {} } } }));
  await page.route('**/api/sync/pull**', (route) => (phone.isOffline ? route.abort() : route.fulfill({ json: { changes: records.map(([type, record]) => ({ type, id: record.id, operation: 'upsert', record })), next_cursor: 'c1', has_more: false, project_ids: [garcia.id], is_first: true } })));
  await page.route('**/api/sync/push', (route) => {
    if (phone.isOffline) return route.abort();
    const { operations } = route.request().postDataJSON();
    // Like the server, what it accepts comes down with the next download.
    if (!phone.isClosed && !phone.conflict) operations.forEach(accept);
    phone.sent.push(...operations.map(({ payload }: { payload: Sent }) => payload));
    return route.fulfill({ json: { results: operations.map(({ id, payload }: { id: string; payload: { id: string } }) => (phone.isClosed ? { id, status: 'rejected', error: { code: 'DAILY_LOG_CLOSED', message: 'Esta bitácora ya se cerró. Agrega lo que falta como nota aclaratoria.' } } : phone.conflict ? { id, status: 'conflict', error: { code: 'VERSION_CONFLICT', message: 'Alguien más cambió esta bitácora.' }, current: phone.conflict } : { id, status: 'applied', record: { id: payload.id, version: 1 } })) } });
  });
  await page.goto('/bitacoras/nueva');
  await expect(page.getByLabel('Personas en obra')).toBeVisible();
  return phone;
}

test('a day is captured without a signal, with the people of the list', async ({ page }) => {
  const phone = await open(page);
  await expect(page.getByRole('heading', { name: 'Bitácora de hoy' })).toBeVisible();
  await expect(page.getByLabel('Personas en obra')).toHaveValue('2');
  await expect(page.getByText('Tomado del pase de lista.')).toBeVisible();
  phone.isOffline = true;
  await save(page);
  await expect(page.getByText('Elige el clima del día.')).toBeVisible();
  await page.getByLabel('Clima extremo').check();
  const sheet = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Agregar actividad' }).click();
  await sheet.getByLabel('Avance %').fill('160');
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await expect(sheet.getByText('Escribe al menos 3 letras.')).toBeVisible();
  await expect(sheet.getByText('Escribe un avance de 0 a 100.')).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Actividad' }).fill('Armado de cimbra');
  await sheet.getByLabel('Lugar').fill('Segundo nivel');
  await sheet.getByLabel('Avance %').fill('60');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await expect(page.getByText('60 % · Segundo nivel · Avanzó')).toBeVisible();
  await page.getByRole('button', { name: 'Agregar material' }).click();
  await sheet.getByRole('textbox', { name: 'Material' }).fill('Cemento');
  await sheet.getByLabel('Unidad').fill('bulto');
  await sheet.getByLabel('Cantidad').fill('12,5000');
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await expect(sheet.getByText('Escribe una cantidad mayor a cero.')).toBeVisible();
  await sheet.getByLabel('Cantidad').fill('12,5');
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await page.getByRole('button', { name: 'Agregar incidente' }).click();
  const help = sheet.getByText('Describe lo ocurrido sin detalles médicos');
  await expect(help).toBeVisible();
  await sheet.getByLabel('Tipo de incidente').selectOption('delay');
  await expect(help).toHaveCount(0);
  await sheet.getByLabel('Qué pasó').fill('Llegó tarde la olla');
  await sheet.getByLabel('Ya se resolvió').check();
  await sheet.getByLabel('Cómo se resolvió (opcional)').fill('Se coló en la tarde');
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  await page.getByRole('button', { name: 'Agregar decisión' }).click();
  await sheet.getByLabel('Qué se decidió').fill('Colar el lunes');
  await sheet.getByRole('button', { name: 'Agregar' }).click();
  expect(await violations(page)).toEqual([]);
  await save(page);
  await expect(page.getByText('Guardada en este dispositivo')).toBeVisible();
  await page.getByRole('button', { name: 'Seguir editando' }).click();
  await expect(page.getByText('12.5 bultos')).toBeVisible();
  phone.isOffline = false;
  await page.getByLabel('Personas en obra').fill('6');
  await expect(page.getByText('El pase de lista dice 2.')).toBeVisible();
  await save(page);
  await expect(page.getByText('Bitácora guardada')).toBeVisible();
  // Everything went up together.
  expect(phone.sent).toHaveLength(1);
  expect(phone.sent[0]).toMatchObject({ version: null, weather: 'extreme', workers_present: 6, type: 'daily' });
  expect(phone.sent[0]!.entries.map(({ payload }) => payload)).toEqual([
    { progress: '0.6', location: 'Segundo nivel', result: 'advanced' }, { quantity: '12.5', unit: 'bulto', material_id: null },
    { type: 'delay', resolved: true, resolution: 'Se coló en la tarde' }, {},
  ]);
});

test('what others wrote is seen, and only the change is sent', async ({ page }) => {
  const phone = await open(page, [saved]);
  await expect(page.getByLabel('Nublado')).toBeChecked();
  await expect(page.getByText('50 % · Eje A · Avanzó · María Ruiz')).toBeVisible();
  await save(page);
  await expect(page.getByText('No has cambiado nada todavía.')).toBeVisible();
  await page.getByRole('button', { name: 'Cambiar Colado de zapatas' }).click();
  await page.getByRole('dialog').getByLabel('Terminado').check();
  await page.getByRole('dialog').getByRole('button', { name: 'Aplicar' }).click();
  await save(page);
  await expect(page.getByText('Bitácora guardada')).toBeVisible();
  expect(phone.sent[0]).toMatchObject({ weather: null, workers_present: null, removed: [], entries: [{ version: 2, payload: { progress: '0.5', location: 'Eje A', result: 'finished' } }] });
});

test('a closed day is not changed, and another type of log starts empty', async ({ page }) => {
  const opened = open(page, [{ ...saved, status: 'closed' }]);
  await expect(page.getByText('Esta bitácora ya está cerrada')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toHaveCount(0);
  await page.getByLabel('Tipo de bitácora').selectOption('visit');
  const phone = await opened;
  await expect(page.getByText('Colado de zapatas')).toHaveCount(0);
  await page.getByLabel('Soleado').check();
  await save(page);
  await expect(page.getByText('Bitácora guardada')).toBeVisible();
  expect(phone.sent[0]).toMatchObject({ type: 'visit', version: null, weather: 'sunny' });
});

test('photos are chosen together and go up after the log, also when nothing else changed', async ({ page, isMobile }) => {
  const phone = await open(page, [saved]);
  const uploaded: string[] = [];
  await page.route('**/api/files**', (route) => { if (route.request().method() === 'POST') uploaded.push(route.request().postDataJSON().daily_log_id); return route.abort(); });
  const picture = async (name: string) => ({ name, mimeType: 'image/png', buffer: await sharp({ create: { width: 60, height: 40, channels: 3, background: 'orange' } }).png().toBuffer() });
  const photos = page.getByRole('region', { name: 'Fotos' });
  // A phone asks first where they come from.
  const choose = async (files: Parameters<ReturnType<typeof page.getByLabel>['setInputFiles']>[0]) => {
    if (isMobile) await photos.getByRole('button', { name: 'Agregar fotos' }).click();
    await photos.getByLabel(isMobile ? 'Elegir de la galería' : 'Elegir fotos').setInputFiles(files);
  };
  await choose([await picture('a.png'), await picture('b.png')]);
  await expect(photos.getByRole('img', { name: 'Foto 2' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await photos.getByRole('button', { name: 'Quitar foto 1' }).click();
  await expect(photos.getByRole('img')).toHaveCount(1);
  await choose({ name: 'plano.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
  await expect(photos.getByText('Aquí solo se admiten fotos.')).toBeVisible();
  await choose(await Promise.all(Array.from({ length: 20 }, (_, one) => picture(`${one}.png`))));
  await expect(photos.getByText('Se admiten hasta 20 fotos.')).toBeVisible();
  await save(page);
  await expect(page.getByText('Fotos guardadas en este dispositivo')).toBeVisible();
  await expect.poll(() => uploaded[0]).toBe(saved.id);
  expect(phone.sent).toEqual([]);
});

test('the same data changed by two people has a choice, and the rest stays', async ({ page }) => {
  const phone = await open(page, [saved], 'America/Tijuana');
  const authors = { weather: { name: 'Eva Soto', at: '2026-01-27T16:05:00Z' }, [saved.entries[0]!.id]: { name: 'José Díaz', at: '2026-01-27T02:30:00Z' } };
  phone.conflict = { ...saved, version: 4, weather: 'rainy', workers_present: 5, authors, entries: [{ ...saved.entries[0], description: 'Colado de trabes', version: 3 }] };
  await page.getByLabel('Personas en obra').fill('6');
  await page.getByLabel('Soleado').check();
  await page.getByRole('button', { name: 'Cambiar Colado de zapatas' }).click();
  await page.getByRole('dialog').getByLabel('Avance %').fill('80');
  await page.getByRole('dialog').getByRole('button', { name: 'Aplicar' }).click();
  await save(page);
  await page.getByRole('link', { name: 'Comparar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Clima' })).toBeVisible();
  // Each one who changed it last, with the clock of the company. Who created the entry did not change it.
  await expect(page.getByRole('radio', { name: 'Lluvia Eva Soto · hoy 08:05' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Colado de trabes.* José Díaz · ayer 18:30$/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: '5 Otra persona', exact: true })).toBeVisible();
  await expect(page.getByText('María Ruiz')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  const decide = page.getByRole('button', { name: 'Guardar decisión' }).filter({ visible: true });
  await decide.click();
  await expect(page.getByText('Elige cuál vale para cada diferencia.', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: /Lluvia/ }).check();
  await page.getByRole('radio', { name: /80 %/ }).check();
  await page.getByRole('radio', { name: '6 Tú' }).check();
  phone.conflict = undefined;
  await decide.click();
  await page.waitForURL('**/pendientes');
  await expect(page.getByText('Todo está al día')).toBeVisible();
  expect(phone.sent.at(-1)).toMatchObject({ version: 4, weather: null, workers_present: 6, entries: [{ version: 3, payload: { progress: '0.8' } }] });
});

test('a day is closed without a signal, clarified, opened again and closed for good', async ({ page }) => {
  const phone = await open(page, [{ ...saved, entries: [] }]);
  phone.isOffline = true;
  const close = page.getByRole('button', { name: 'Cerrar día' }).filter({ visible: true });
  await close.click();
  await expect(page.getByText('Agrega al menos una actividad o un incidente antes de cerrar.')).toBeVisible();
  await page.getByRole('button', { name: 'Agregar actividad' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Actividad' }).fill('Colado de losa');
  await page.getByRole('dialog').getByRole('button', { name: 'Agregar' }).click();
  await close.click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('dialog', { name: 'Cerrar el día' }).getByRole('button', { name: 'Cerrar día' }).click();
  await expect(page.getByText('Día cerrado en este dispositivo')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toHaveCount(0);
  const note = async (body: string) => {
    await page.getByRole('button', { name: 'Agregar nota aclaratoria' }).click();
    await page.getByRole('dialog').getByLabel('Nota').fill(body);
    await page.getByRole('dialog').getByRole('button', { name: 'Agregar' }).click();
  };
  await note('No');
  await expect(page.getByRole('dialog').getByText('Escribe entre 3 y 2,000 letras.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  await note('La olla llegó a las 11.');
  await expect(page.getByRole('region', { name: 'Notas aclaratorias' }).getByText('Por subir')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Cancelar el cierre' }).click();
  await expect(page.getByText('Las notas que esperan se descartan.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar el cierre' }).click();
  await expect(page.getByText('Colado de losa')).toBeVisible();
  phone.isOffline = false;
  await close.click();
  await page.getByRole('dialog', { name: 'Cerrar el día' }).getByRole('button', { name: 'Cerrar día' }).click();
  await expect.poll(() => phone.sent.length).toBe(2);
  expect(phone.sent[0]!.entries).toHaveLength(1);
  expect(phone.sent[1]).toMatchObject({ id: saved.id, project_id: garcia.id });
});

test('what arrives after the closing goes as a note, with the words of this person', async ({ page }) => {
  const phone = await open(page, [saved]);
  phone.isClosed = true;
  await page.getByRole('button', { name: 'Agregar decisión' }).click();
  await page.getByRole('dialog').getByLabel('Qué se decidió').fill('Colar el lunes');
  await page.getByRole('dialog').getByRole('button', { name: 'Agregar' }).click();
  await save(page);
  await expect(page.getByText('El servidor no aceptó esta bitácora')).toBeVisible();
  await page.getByRole('link', { name: 'Ver lo que falta por subir' }).click();
  await expect(page.getByRole('button', { name: /^Intentar de nuevo/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Enviar como nota/ }).click();
  const note = page.getByRole('dialog').getByLabel('Nota');
  await expect(note).toHaveValue('Colar el lunes');
  await note.fill('Se decidió colar el lunes');
  expect(await violations(page)).toEqual([]);
  phone.isClosed = false;
  await page.getByRole('dialog').getByRole('button', { name: 'Agregar' }).click();
  await expect(page.getByText('Todo está al día')).toBeVisible();
  expect(phone.sent.at(-1)).toMatchObject({ body: 'Se decidió colar el lunes', log: { id: saved.id } });
});

test('a phone offers the camera, the gallery or a file, and says how many fit', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a desktop chooses files directly');
  await open(page, [saved]);
  const photos = page.getByRole('region', { name: 'Fotos' });
  const buffer = await sharp({ create: { width: 60, height: 40, channels: 3, background: 'orange' } }).png().toBuffer();
  const sheet = page.getByRole('dialog', { name: 'Agregar foto' });
  await photos.getByRole('button', { name: 'Agregar fotos' }).click();
  await expect(sheet.getByLabel('Tomar foto')).toHaveAttribute('capture', 'environment');
  await expect(sheet.getByText('Hasta 20 fotos')).toBeVisible();
  await expect(sheet.getByLabel('Guardar el lugar de las fotos que tome')).not.toBeChecked();
  expect(await violations(page)).toEqual([]);
  await sheet.getByLabel('Elegir un archivo').setInputFiles({ name: 'muro.png', mimeType: 'image/png', buffer });
  await expect(sheet).toBeHidden();
  await expect(photos.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await photos.getByRole('button', { name: 'Agregar fotos' }).click();
  await expect(sheet.getByText('Hasta 19 fotos')).toBeVisible();
  await sheet.getByRole('button', { name: 'Cerrar' }).click();
  await expect(photos.getByRole('button', { name: 'Agregar fotos' })).toBeFocused();
});
