import { expect, type Page, test } from '@playwright/test';
import { givesFocusBack, legible as violations } from './legible';

const garcia = { id: '10000000-0000-4000-8000-000000000001', name: 'Familia García', contact_name: 'Juan García', phone: '7715550101', email: null, address: null, city: 'Pachuca', rfc: null, notes: null, archived_at: null, version: 1, active_projects: 1, suspended_projects: 0, contract_cents: 531_250_00, balance_cents: 30_044_00 };
const north = { ...garcia, id: '10000000-0000-4000-8000-000000000002', name: 'Logística del Norte', contact_name: 'Ana Ruiz', phone: '7715550102', suspended_projects: 1, contract_cents: 1_490_000_00, balance_cents: 85_000_00 };

async function enter(page: Page, role = 'manager') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
  await page.route('**/api/clients/*/summary', (route) => route.fulfill({ json: summary }));
  await page.route('**/api/receivables?*', (route) => route.fulfill({ json: owed([account]) }));
}
const account = { id: 'r1', client_id: garcia.id, debtor_name: garcia.name, project_name: null as string | null, description: 'Estimación EST-2026-0003', due_date: '2026-01-30', total_cents: 40_044_00, pending_cents: 30_044_00, status: 'partial', due: 'later' };
const owed = (data: object[], next_cursor: string | null = null) => ({ data, next_cursor, totals: {} });
const summary = {
  client_since: '2025-12-03', contract_cents: 531_250_00, collected_cents: 265_000_00, withheld_cents: 625_00, pending_cents: 30_044_00, overdue_cents: 0, next_due_date: '2026-01-29',
  projects: [{ id: 'p1', name: 'Casa García', status: 'active', physical_progress: '0.38', financial_progress: '0.5', is_out_of_step: true }],
  quotes: [{ id: 'q1', folio: 'COT-2025-0110', project_name: 'Casa residencial', issued_on: '2025-12-15', status: 'accepted', total_cents: 616_250_00 }],
  payments: [{ occurred_on: '2025-12-20', description: 'Anticipo', total_cents: 308_125_00 }],
};
const totals = { count: 2, contract_cents: 2_021_250_00, balance_cents: 115_044_00 };
const seen = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });

test('the list shows the clients with what they owe, by pages, and finds one', async ({ page, isMobile }) => {
  await enter(page);
  const asked: string[] = [];
  let fails = true;
  await page.route('**/api/clients?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    if (query.get('q')) return route.fulfill({ json: { data: query.get('q') === 'nadie' ? [] : [north], next_cursor: null, totals: { ...totals, count: 1 } } });
    if (!query.get('cursor')) return route.fulfill({ json: { data: [garcia], next_cursor: 'sigue', totals } });
    if (fails) { fails = false; return route.abort(); }
    return route.fulfill({ json: { data: [north], next_cursor: null, totals } });
  });
  await page.goto('/clientes');
  await expect(seen(page, 'Familia García')).toBeVisible();
  await expect(seen(page, '2 clientes')).toBeVisible();
  await expect(seen(page, '$30,044.00')).toBeVisible();
  if (!isMobile) await expect(seen(page, '$2,021,250.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Ver más' }).click();
  await expect(page.getByText('No pudimos cargar más.')).toBeVisible();
  await page.getByRole('button', { name: 'Ver más' }).click();
  await expect(seen(page, 'Logística del Norte')).toBeVisible();
  await expect(seen(page, 'Familia García')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver más' })).toHaveCount(0);

  const search = page.getByRole('searchbox');
  await search.pressSequentially('norte');
  await expect(seen(page, 'Familia García')).toHaveCount(0);
  await expect(seen(page, 'Logística del Norte')).toBeVisible();
  await expect.poll(() => asked.at(-1)).toBe('q=norte');
  await search.fill('nadie');
  await expect(page.getByText('Ningún cliente coincide')).toBeVisible();
});

test('a client is registered once, and what is wrong is told in its field', async ({ page, isMobile }) => {
  await enter(page);
  const sent: Record<string, string>[] = [];
  let isWrong = true;
  await page.route(/\/api\/clients(\?.*)?$/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: isWrong ? [] : [garcia], next_cursor: null, totals } });
    sent.push(route.request().postDataJSON());
    if (isWrong) { isWrong = false; return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos del cliente.', fields: { phone: 'Escribe los 10 dígitos del teléfono.' } } } }); }
    return route.fulfill({ status: 201, json: garcia });
  });
  await page.goto('/clientes');
  await expect(page.getByText('Aún no tienes clientes')).toBeVisible();
  if (isMobile) await page.getByRole('link', { name: 'Agregar cliente' }).click();
  else {
    const add = page.getByRole('button', { name: 'Nuevo cliente' });
    const [title, button] = [(await page.getByRole('main').getByRole('heading', { name: 'Clientes', level: 1 }).boundingBox())!, (await add.boundingBox())!];
    expect(button.y).toBeLessThan(title.y + title.height); // in the row of the title
    await add.click();
  }
  await page.getByLabel('Nombre o razón social').fill('Familia García');
  await page.getByLabel('Persona de contacto').fill('Juan García');
  await page.getByRole('textbox', { name: 'Teléfono' }).fill('123');
  const save = page.getByRole('button', { name: /^Guardar/ }).filter({ visible: true });
  await save.click();
  await expect(page.getByRole('textbox', { name: 'Teléfono' })).toHaveAccessibleDescription(/10 dígitos/);
  expect(await violations(page)).toEqual([]);
  await page.getByRole('textbox', { name: 'Teléfono' }).fill('771 555 0101');
  await save.click();
  await expect(seen(page, 'Familia García').first()).toBeVisible();
  await expect(page).toHaveURL('/clientes');
  expect(sent[1]).toMatchObject({ name: 'Familia García', contact_name: 'Juan García', phone: '771 555 0101', id: sent[0]!.id });
});

test('who cannot write only consults, a resident has no access and a failure can be tried again', async ({ page }) => {
  await enter(page, 'accountant');
  await page.route('**/api/clients?*', (route) => route.abort());
  await page.goto('/clientes');
  await expect(page.getByText('No pudimos cargar tus clientes')).toBeVisible();
  await page.route('**/api/clients?*', (route) => route.fulfill({ json: { data: [garcia], next_cursor: null, totals: { ...totals, count: 1 } } }));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(seen(page, 'Familia García')).toBeVisible();
  await expect(page.getByText(/Agregar cliente|Nuevo cliente/).filter({ visible: true })).toHaveCount(0);
  await enter(page, 'resident');
  await page.reload();
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
});

test('a client is edited, archived when it has no active projects, and restored', async ({ page }) => {
  await enter(page);
  let client: object = { ...garcia, notes: 'Prefiere llamadas por la tarde' };
  let answer: { status: number; json: object } = { status: 409, json: { error: { code: 'CLIENT_HAS_ACTIVE_PROJECTS', message: 'Familia García tiene 1 obra activa. Termínala o cancélala antes de archivarlo.' } } };
  await page.route('**/api/clients?*', (route) => route.fulfill({ json: { data: [garcia], next_cursor: null, totals } }));
  const sent: object[] = [];
  await page.route(`**/api/clients/${garcia.id}`, (route) => {
    if (route.request().method() === 'PATCH') { sent.push(route.request().postDataJSON()); client = { ...client, name: 'Familia García Ruiz', version: 2 }; }
    return route.fulfill({ json: client });
  });
  await page.route(`**/api/clients/${garcia.id}/archive`, (route) => { if (answer.status === 200) client = { ...client, archived_at: '2026-01-10T00:00:00Z' }; return route.fulfill(answer); });
  await page.route(`**/api/clients/${garcia.id}/unarchive`, (route) => { client = { ...client, archived_at: null }; return route.fulfill({ json: client }); });

  await page.goto('/clientes');
  await page.getByRole('link', { name: /Familia García/ }).filter({ visible: true }).click();
  await expect(page.getByText('Prefiere llamadas por la tarde')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('link', { name: 'Editar datos' }).click();
  await expect(page.getByRole('textbox', { name: 'Teléfono' })).toHaveValue('771 555 0101');
  await page.getByLabel('Nombre o razón social').fill('Familia García Ruiz');
  await page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'Familia García Ruiz' })).toBeVisible();
  expect(sent).toMatchObject([{ version: 1, name: 'Familia García Ruiz', notes: 'Prefiere llamadas por la tarde' }]);

  const archive = async () => {
    await page.getByRole('button', { name: 'Archivar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Archivar' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  };
  await archive();
  await expect(page.getByText('tiene 1 obra activa')).toBeVisible();
  answer = { status: 200, json: client };
  await archive();
  await expect(page.getByText('Este cliente está archivado.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar datos' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Restaurar' }).click();
  await expect(page.getByRole('link', { name: 'Editar datos' })).toBeVisible();
});

test('the list is filtered and ordered, and goes back to the start', async ({ page }) => {
  await enter(page);
  const asked: string[] = [];
  await page.route('**/api/clients?*', (route) => { asked.push(new URL(route.request().url()).search); return route.fulfill({ json: { data: [garcia], next_cursor: null, totals } }); });
  await page.goto('/clientes');
  await givesFocusBack(page, page.getByRole('button', { name: 'Filtrar' }));
  await page.getByRole('button', { name: 'Filtrar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtrar clientes' });
  await sheet.getByText('Con saldo').click();
  await sheet.getByText('Archivados').click();
  await sheet.getByLabel('Ordenar por').selectOption('balance');
  expect(await violations(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Aplicar' }).click();
  await expect.poll(() => asked.at(-1)).toBe('?balance=owed&archived=true&order=balance');
  await page.getByRole('button', { name: 'Filtrar (2)' }).click();
  await expect(sheet.getByRole('radio', { name: 'Con saldo' })).toBeChecked();
  await sheet.getByRole('button', { name: 'Limpiar' }).click();
  await expect.poll(() => asked.at(-1)).toBe('');
});

test('a client is called, written to or emailed in one touch', async ({ page }) => {
  await enter(page);
  await page.route(`**/api/clients/${garcia.id}`, (route) => route.fulfill({ json: { ...garcia, email: 'juan@ejemplo.test' } }));
  await page.goto(`/clientes/${garcia.id}`);
  await expect(page.getByRole('link', { name: 'Correo' })).toHaveAttribute('href', 'mailto:juan%40ejemplo.test');
  await page.getByRole('button', { name: 'Llamar' }).click();
  await expect(page.getByRole('link', { name: 'Llamar ahora' })).toHaveAttribute('href', 'tel:+527715550101');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'WhatsApp' }).click();
  await expect(page.getByRole('textbox', { name: 'Mensaje' })).toHaveValue('Hola, Juan. ');
  await page.getByRole('textbox', { name: 'Mensaje' }).fill('Hola, Juan. ¿Nos vemos hoy?');
  expect(await violations(page)).toEqual([]);
  await expect(page.getByRole('link', { name: 'Abrir WhatsApp' })).toHaveAttribute('href', `https://wa.me/527715550101?text=${encodeURIComponent('Hola, Juan. ¿Nos vemos hoy?')}`);
});

test('everything of a client is in one place, and each amount says if it has VAT', async ({ page, isMobile }) => {
  await enter(page);
  await page.route(`**/api/clients/${garcia.id}`, (route) => route.fulfill({ json: garcia }));
  await page.goto(`/clientes/${garcia.id}`);
  await expect(seen(page, isMobile ? 'Contrato y cobrado sin IVA' : '50% del contrato, sin IVA')).toBeVisible();
  await expect(seen(page, 'vence el 29 ene 2026')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Casa García' })).toHaveAttribute('href', '/proyectos/p1');
  await expect(seen(page, '38%')).toBeVisible();
  await expect(seen(page, 'Desfasada')).toBeVisible();
  await expect(page.getByRole('link', { name: 'COT-2025-0110' })).toHaveAttribute('href', '/cotizaciones/q1');
  await expect(seen(page, '$308,125.00')).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('what a client owes opens account by account, without those of another with the same name', async ({ page }) => {
  await open(page);
  let asked = new URLSearchParams();
  const late = { ...account, id: 'r2', description: 'Anticipo', project_name: 'Casa García', due_date: '2026-01-10', pending_cents: 10_000_00, due: 'overdue' };
  let data = [late, { ...account, pending_cents: 20_044_00 }, { ...account, id: 'r3', client_id: north.id, description: 'Ajena' }];
  await page.route('**/api/receivables?*', (route) => { asked = new URL(route.request().url()).searchParams; return route.fulfill({ json: owed(data) }); });
  await page.reload();
  const accounts = page.getByRole('region', { name: 'Cuentas por cobrar' });
  await expect(accounts.getByRole('link', { name: 'Estimación EST-2026-0003' })).toHaveAttribute('href', '/finanzas/cobro/r1');
  await expect(accounts.getByRole('link', { name: 'Anticipo' })).toHaveAttribute('href', '/finanzas/cobro/r2');
  for (const text of ['Vencida', '$10,000.00', '$20,044.00']) await expect(accounts.getByText(text, { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(accounts.getByRole('link')).toHaveCount(2);
  expect(Object.fromEntries(asked)).toEqual({ q: garcia.name, view: 'pending' });
  expect(await violations(page)).toEqual([]);
  // An account keeps the name that the client had: if they do not add up, the whole list is offered.
  data = [late];
  await page.reload();
  await expect(accounts.getByRole('link', { name: 'Ver todas las cuentas' })).toHaveAttribute('href', '/finanzas/cobro');
});

test('the accounts of a client say that they did not load, and are not asked for when nothing is owed', async ({ page }) => {
  await open(page);
  let asked = 0;
  await page.route('**/api/receivables?*', (route) => { asked += 1; return asked === 1 ? route.abort() : route.fulfill({ json: owed([account]) }); });
  await page.reload();
  await expect(page.getByText('No pudimos cargar sus cuentas')).toBeVisible();
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('link', { name: 'Estimación EST-2026-0003' })).toBeVisible();
  await page.route('**/api/clients/*/summary', (route) => route.fulfill({ json: { ...summary, pending_cents: 0, next_due_date: null } }));
  await page.reload();
  await expect(seen(page, 'Con el IVA de cada obra').or(seen(page, 'con el IVA de cada obra')).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Cuentas por cobrar' })).toHaveCount(0);
  expect(asked).toBe(2);
});

const open = async (page: Page, changes: object = {}) => {
  await enter(page);
  await page.route(`**/api/clients/${garcia.id}`, (route) => route.fulfill({ json: { ...garcia, email: 'juan@ejemplo.test', notes: 'Prefiere la tarde', ...changes } }));
  await page.goto(`/clientes/${garcia.id}`);
};
const box = async (page: Page, name: string) => (await page.getByRole('region', { name }).boundingBox())!;

test('on a desktop no table goes beyond its card, however long the names are', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.setViewportSize({ width: 1280, height: 900 });
  await enter(page);
  const long = `Residencial ${'Supercalifragilistico'.repeat(3)} de la familia García`;
  await page.route('**/api/clients/*/summary', (route) => route.fulfill({ json: { ...summary, projects: [{ ...summary.projects[0], name: long }], quotes: [{ ...summary.quotes[0], project_name: long }], payments: [{ ...summary.payments[0], description: long }] } }));
  await page.route(`**/api/clients/${garcia.id}`, (route) => route.fulfill({ json: garcia }));
  await page.goto(`/clientes/${garcia.id}`);
  // Measured once everything is in its place.
  await expect(page.getByRole('region', { name: 'Pagos' }).getByRole('table')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Datos de contacto' })).toBeVisible();
  const contact = await box(page, 'Datos de contacto');
  for (const name of ['Obras', 'Cotizaciones', 'Pagos']) {
    const card = await box(page, name);
    const table = (await page.getByRole('region', { name }).getByRole('table').boundingBox())!;
    expect(table.x + table.width, name).toBeLessThanOrEqual(card.x + card.width);
    expect(card.x + card.width, name).toBeLessThanOrEqual(contact.x);
  }
});

test('on a desktop each section is one card, and contact actions go beside the title', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await open(page);
  await expect(page.getByRole('table', { name: 'Obras del cliente' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Obras/ })).toHaveCount(1);
  await expect(page.getByText('Obras del cliente')).toHaveCSS('clip-path', 'inset(50%)'); // only for the screen reader
  await expect(page.getByRole('region', { name: 'Datos de contacto' }).getByRole('link', { name: 'Editar datos' })).toHaveAttribute('href', `/clientes/${garcia.id}/editar`);
  await expect(page.getByRole('region', { name: 'Notas' })).toContainText('Prefiere la tarde');
  const title = (await page.getByRole('main').getByRole('heading', { level: 1 }).boundingBox())!;
  const whatsApp = (await page.getByRole('button', { name: 'WhatsApp' }).boundingBox())!;
  expect(whatsApp.x).toBeGreaterThan(title.x + title.width);
  for (const name of ['Estado de cuenta', 'Archivar']) await expect(page.getByRole('button', { name })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nueva obra' })).toBeVisible();
});

test('a date that already passed is not announced as one to come', async ({ page }) => {
  await open(page);
  await page.route('**/api/clients/*/summary', (route) => route.fulfill({ json: { ...summary, overdue_cents: 30_044_00 } }));
  await page.reload();
  await expect(seen(page, /venció el 29 ene 2026/).or(seen(page, '$30,044.00 vencidos')).first()).toBeVisible();
  await expect(page.getByText(/vence el 29 ene 2026/)).toHaveCount(0);
});

test('on a phone the amounts are one card, each list is rows and the contact goes last', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page);
  const amounts = page.getByRole('region', { name: 'Importes' });
  await expect(amounts).toContainText('$531,250.00');
  await expect(amounts).toContainText('$30,044.00');
  await expect(amounts.getByText('Contrato y cobrado sin IVA. Por cobrar con el IVA de cada obra, vence el 29 ene 2026.')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Obras' }).getByRole('link', { name: /Casa García.*38% ejecutado/ })).toHaveAttribute('href', '/proyectos/p1');
  await expect(page.getByRole('region', { name: 'Cotizaciones' }).getByRole('link', { name: /COT-2025-0110.*15 dic 2025.*Aceptada.*\$616,250\.00/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Pagos' }).getByRole('listitem')).toContainText(['Anticipo']);
  expect((await box(page, 'Datos de contacto')).y).toBeGreaterThan((await box(page, 'Pagos')).y);
  expect(await violations(page)).toEqual([]);
});
