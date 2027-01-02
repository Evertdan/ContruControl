import { expect, type Page, test } from '@playwright/test';
import { answer, builder, housing } from './tax-kind';
import { givesFocusBack, legible as violations } from './legible';

const garcia = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', client_name: 'Familia García', location: 'Pachuca', status: 'active', is_out_of_step: true, physical_progress: '0.38', financial_progress: '0.5', contract_cents: 531_250_00, estimated_profit_cents: 106_250_00 };
const nave = { ...garcia, id: '30000000-0000-4000-8000-000000000002', name: 'Nave Sur', client_name: 'Remodelaciones del Norte', location: 'Tula', status: 'suspended', is_out_of_step: false, physical_progress: null, financial_progress: '1.2', contract_cents: 640_000_00, estimated_profit_cents: null };
const counts = { active: 3, suspended: 1, completed: 0, cancelled: 0 };

async function enter(page: Page, role = 'manager') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: {} } } }));
}
const seen = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });

test('the list shows how each project goes, and is searched, filtered and sorted', async ({ page, isMobile }) => {
  await enter(page);
  const asked: string[] = [];
  await page.route('**/api/clients?*', (route) => route.fulfill({ json: { data: [{ id: '10000000-0000-4000-8000-000000000001', name: 'Familia García' }], next_cursor: null } }));
  await page.route('**/api/projects?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    return route.fulfill({ json: { data: query.get('q') ? [] : query.get('status') === 'suspended' ? [nave] : [garcia, nave], next_cursor: null, counts } });
  });
  await page.goto('/proyectos');
  await expect(page.getByRole('link', { name: 'Casa García' })).toBeVisible();
  await expect(seen(page, '3 activas · 1 suspendida')).toBeVisible();
  await expect(seen(page, '38%')).toBeVisible();
  await expect(seen(page, '120%')).toBeVisible();
  await expect(seen(page, 'Desfasada')).toBeVisible();
  // The progress of the project without a budget, and on desktop its estimated profit too.
  await expect(page.getByText(/Sin presupuesto/).filter({ visible: true })).toHaveCount(isMobile ? 1 : 2);
  // Every row has the same house on a desktop, as in the mockup, and a phone does not download it.
  const drawings = page.getByRole('table').locator('img[src="/ilustraciones/casa.svg"][alt=""]');
  await expect(drawings.filter({ visible: true })).toHaveCount(isMobile ? 0 : 2);
  if (!isMobile) await expect.poll(() => drawings.first().evaluate((one: HTMLImageElement) => [one.clientWidth, one.clientHeight, one.complete && one.naturalWidth > 0])).toEqual([64, 44, true]);
  else expect(await page.evaluate(() => performance.getEntriesByName(new URL('/ilustraciones/casa.svg', location.href).href).length)).toBe(0);
  if (!isMobile) await expect(seen(page, '$106,250.00')).toBeVisible();
  // Only where there is a profit to read.
  await expect(page.getByText('La utilidad no incluye cargas sociales').filter({ visible: true })).toHaveCount(isMobile ? 0 : 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await violations(page)).toEqual([]);

  await page.getByRole('button', { name: 'Suspendidas' }).click();
  await expect(page.getByRole('link', { name: 'Casa García' })).toHaveCount(0);
  await givesFocusBack(page, page.getByRole('button', { name: 'Filtrar (1)' }));
  await page.getByRole('button', { name: 'Filtrar (1)' }).click();
  // The button says how many there are, while what is known covers what was chosen.
  await expect(page.getByRole('button', { name: 'Ver 1 obra', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Todas' }).check();
  await expect(page.getByRole('button', { name: 'Ver 4 obras' })).toBeVisible();
  await page.getByRole('radio', { name: 'Suspendidas' }).check();
  await page.getByLabel('Cliente', { exact: true }).selectOption('Familia García');
  const order = page.getByRole('group', { name: 'Ordenar por' });
  await expect(order.getByRole('radio')).toHaveCount(3);
  await expect(order.getByRole('radio', { name: 'Recientes' })).toBeChecked();
  await order.getByText('Avance').click();
  await expect(order.getByRole('radio', { name: 'Avance' })).toBeChecked();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Ver obras' }).click();
  await expect.poll(() => asked.at(-1)).toBe('status=suspended&client_id=10000000-0000-4000-8000-000000000001&order=progress');
  await page.getByRole('searchbox').fill('nadie');
  await expect(page.getByText('Ninguna obra coincide')).toBeVisible();
});

test('a resident sees the assigned projects without money', async ({ page }) => {
  await enter(page, 'resident');
  const { id, name, client_name, location, status } = garcia;
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id, name, client_name, location, status }], next_cursor: null, counts: { ...counts, active: 1, suspended: 0 } } }));
  await page.goto('/proyectos');
  await expect(page.getByRole('link', { name: 'Casa García' })).toBeVisible();
  await expect(seen(page, '1 activa')).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByText('$')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Nueva obra' })).toHaveCount(0);
});

test('without projects, or without a signal, it says what to do', async ({ page }) => {
  await enter(page);
  let isDown = true;
  await page.route('**/api/projects?*', (route) => (isDown ? route.abort() : route.fulfill({ json: { data: [], next_cursor: null, counts: { ...counts, active: 0, suspended: 0 } } })));
  await page.goto('/proyectos');
  await expect(page.getByText('No pudimos cargar tus obras')).toBeVisible();
  isDown = false;
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('Aún no tienes obras')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver cotizaciones' })).toHaveAttribute('href', '/cotizaciones');
  await enter(page, 'resident');
  await page.reload();
  await expect(page.getByText('Aún no tienes obras')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver cotizaciones' })).toHaveCount(0);
});

const licence = 'Recomendamos adjuntar la licencia de construcción al expediente de la obra.';
const detail = { ...garcia, version: 3, status_reason: null, description: null, start_date: '2026-01-05', execution_days: 90, payment_terms: null };
const maria = { id: '40000000-0000-4000-8000-000000000001', name: 'María Pérez', role: 'manager', status: 'active' };
const luis = { ...maria, id: '40000000-0000-4000-8000-000000000002', name: 'Luis Hernández', role: 'resident' };
const money = { is_out_of_step: true, physical_progress: '0.38', financial_progress: '0.5', contract_cents: 531_250_00, budget_cents: 425_000_00, spent_cents: 185_500_00, committed_cents: 50_000_00, available_cents: 189_500_00, estimated_profit_cents: 106_250_00, cash: { in_cents: 300_000_00, out_cents: 200_000_00, flow_cents: 100_000_00 }, pending_expenses: { count: 2, total_cents: 1_500_00 } };

test('a project shows its progress and money, and its people are changed', async ({ page }) => {
  await enter(page);
  const sent: object[] = [];
  let team = { version: 3, members: [maria], available: [luis] };
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/projects/${garcia.id}/summary`, (route) => route.fulfill({ json: money }));
  await page.route(`**/api/projects/${garcia.id}/members`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: team });
    sent.push(route.request().postDataJSON());
    team = sent.length === 1 ? { ...team, version: 4 } : { version: 5, members: [luis], available: [maria] };
    return sent.length === 1 ? route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió esta obra. Revisa los datos actuales.' } } }) : route.fulfill({ json: team });
  });
  await page.goto(`/proyectos/${garcia.id}`);
  await expect(page.getByText('Cobraste 12 puntos más de lo ejecutado. Ese dinero aún no es utilidad.')).toBeVisible();
  await expect(page.getByText('Desfasada')).toBeVisible();
  await expect(page.getByText('$106,250.00')).toBeVisible();
  await expect(page.getByText('La utilidad no incluye cargas sociales: IMSS, Infonavit, impuesto sobre nómina, aguinaldo y vacaciones. La real es menor.')).toBeVisible();
  await expect(page.getByText('Hay 2 gastos por autorizar: $1,500.00. Todavía no se suman.')).toBeVisible();
  await expect(page.getByText('5 ene 2026', { exact: true })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Cambiar', exact: true }).click();
  await page.getByRole('checkbox', { name: /María Pérez/ }).uncheck();
  await page.getByRole('checkbox', { name: /Luis Hernández/ }).check();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByRole('checkbox', { name: /María Pérez/ })).toBeChecked();
  await page.getByRole('checkbox', { name: /María Pérez/ }).uncheck();
  await page.getByRole('checkbox', { name: /Luis Hernández/ }).check();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.cc-facts dd', { hasText: 'Luis Hernández' })).toBeVisible();
  expect(sent).toEqual([{ version: 3, members: [luis.id] }, { version: 4, members: [luis.id] }]);
});

test('a project without a budget says so in place of the estimated profit', async ({ page }) => {
  await enter(page);
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/projects/${garcia.id}/summary`, (route) => route.fulfill({ json: { ...money, is_out_of_step: false, physical_progress: null, budget_cents: 0, estimated_profit_cents: null } }));
  await page.route(`**/api/projects/${garcia.id}/members`, (route) => route.fulfill({ json: { version: 3, members: [maria] } }));
  await page.goto(`/proyectos/${garcia.id}`);
  await expect(page.locator('.cc-facts__total', { hasText: 'Utilidad estimada' })).toContainText('Sin presupuesto');
  await expect(page.getByText(/cargas sociales/)).toHaveCount(0);
});

test('a cancelled project shows what came in, went out and is owed, and an active one what its profit leaves out', async ({ page }) => {
  await enter(page);
  let [one, amounts]: object[] = [detail, { ...money, extras_cents: 45_000_00 }];
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: one }));
  await page.route(`**/api/projects/${garcia.id}/summary`, (route) => route.fulfill({ json: amounts }));
  await page.route(`**/api/projects/${garcia.id}/members`, (route) => route.fulfill({ json: { version: 3, members: [maria] } }));
  await page.goto(`/proyectos/${garcia.id}`);
  await expect(page.getByText('No suma $45,000.00 de trabajos que se cobran aparte del contrato.')).toBeVisible();
  one = { ...detail, status: 'cancelled', status_reason: 'El cliente se fue', is_out_of_step: false };
  amounts = { ...money, status: 'cancelled', is_out_of_step: false, estimated_profit_cents: null, extras_cents: 45_000_00, owed: { receivable_cents: 12_000_00, payable_cents: 7_500_00 } };
  await page.goto(`/proyectos/${garcia.id}`);
  const result = page.getByRole('region', { name: 'Resultado, con IVA' });
  for (const text of ['Cobrado$300,000.00', 'Gastado$200,000.00', 'Por cobrar$12,000.00', 'Por pagar$7,500.00']) await expect(result).toContainText(text);
  await expect(result).toContainText('Hay 2 gastos por autorizar');
  await expect(page.getByText(/Utilidad estimada|Flujo de efectivo/)).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  for (const [status, name] of [['cancelled', 'Resultado'], ['active', 'Flujo de efectivo']]) {
    [one, amounts] = [{ ...one, status, tax_kind: 'exempt' }, { ...amounts, status, tax_kind: 'exempt', ...(status === 'active' && { owed: undefined }) }];
    await page.goto(`/proyectos/${garcia.id}`);
    await expect(page.getByRole('region', { name, exact: true })).toContainText('Lo que cobras de esta obra es exento de IVA.');
    await expect(page.getByText(/con IVA/)).toHaveCount(0);
  }
  expect(await violations(page)).toEqual([]);
});

test('a resident sees the project without money, and one of somebody else is not found', async ({ page }) => {
  await enter(page, 'resident');
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: { ...detail, status: 'suspended', status_reason: 'Falta el permiso' } }));
  await page.route(`**/api/projects/${garcia.id}/members`, (route) => route.fulfill({ json: { version: 3, members: [maria, luis] } }));
  await page.goto(`/proyectos/${garcia.id}`);
  await expect(page.getByText('Falta el permiso')).toBeVisible();
  await expect(page.getByText('Luis Hernández')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cambiar', exact: true })).toHaveCount(0);
  expect(asked.filter((url) => url.endsWith('/summary'))).toEqual([]);
  await page.route(`**/api/projects/${nave.id}`, (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto(`/proyectos/${nave.id}`);
  await expect(page.getByText('No encontramos esta obra')).toBeVisible();
});

test('a project is created once with its client, its advance and its people', async ({ page, isMobile }) => {
  await enter(page);
  const client = { id: '10000000-0000-4000-8000-000000000001', name: 'Familia García', contact_name: 'Juan García', phone: '7715550101' };
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/clients?*', (route) => route.fulfill({ json: { data: [client], next_cursor: null } }));
  await page.route(`**/api/clients/${client.id}`, (route) => route.fulfill({ json: client }));
  await page.route('**/api/settings/team', (route) => route.fulfill({ json: { items: [maria, luis].map((one) => ({ ...one, email: 'a@b.test', is_me: false })) } }));
  await page.route('**/api/projects', (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1
      ? route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la obra.', fields: { client_id: 'Elige un cliente.', execution_days: 'Escribe de 1 a 730 días.', contract_cents: 'Escribe el contrato sin IVA, mayor que cero.' } } } })
      : route.fulfill({ status: 201, json: detail });
  });
  const save = () => page.getByRole('button', { name: 'Crear obra' }).filter({ visible: true }).click();
  await page.goto('/proyectos/nuevo');
  await save();
  for (const text of ['Elige un cliente.', 'Escribe de 1 a 730 días.', 'Escribe el contrato sin IVA, mayor que cero.']) await expect(page.getByText(text)).toBeVisible();
  await page.getByRole('button', { name: /Familia García/ }).click();
  await page.getByLabel('Nombre').fill('Casa Ortega');
  await page.getByLabel('Ubicación').fill('Pachuca, Hidalgo');
  await page.getByLabel('Contrato sin IVA').fill('480,000.00');
  await page.getByLabel('Inicio').fill('2026-02-09');
  await page.getByLabel('Días').fill('90');
  await page.getByLabel('Anticipo %').fill('12,5');
  await page.getByLabel('Gerente').selectOption('María Pérez');
  await page.getByLabel('Residente').selectOption('Luis Hernández');
  const tops = await Promise.all(['Inicio', 'Días'].map(async (label) => (await page.getByLabel(label).boundingBox())!.y));
  expect(tops[1], 'the hint under one field does not move the other').toBe(tops[0]);
  await expect(page.getByRole('button', { name: 'Crear obra' }).filter({ visible: true })).toHaveCount(1);
  if (!isMobile) await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', '/proyectos');
  await expect(page.getByRole('heading', { name: 'Datos' })).toBeVisible({ visible: !isMobile });
  const notice = page.getByText('Si vienes de una cotización aceptada, conviértela y no captures dos veces.');
  expect((await notice.boundingBox())!.y).toBeGreaterThan((await page.getByLabel('Descripción (opcional)').boundingBox())!.y);
  expect(await violations(page)).toEqual([]);
  await save();
  await expect(page).toHaveURL(`/proyectos/${sent[0]!.id}`);
  expect(sent[1]).toEqual({ id: sent[0]!.id, client_id: client.id, name: 'Casa Ortega', location: 'Pachuca, Hidalgo', start_date: '2026-02-09', execution_days: 90, contract_cents: 480_000_00, advance_rate: '0.125', tax_kind: 'general', payment_terms: '', description: '', members: [maria.id, luis.id] });

  await page.goto(`/proyectos/nuevo?cliente=${client.id}`);
  await expect(page.getByRole('button', { name: 'Cambiar cliente' })).toBeVisible();
  if (isMobile) await expect(page.getByRole('button', { name: 'Crear obra' }).filter({ visible: true })).toHaveCount(1);
  const kind = page.getByRole('group', { name: 'Tipo de IVA' });
  await expect(kind.getByRole('radio', { name: 'General' })).toBeChecked();
  await answer(page, housing, 'Sí');
  await answer(page, builder, 'Sí');
  await expect(kind.getByRole('radio', { name: 'Exenta' })).toBeChecked();
  await expect(page.getByText(licence)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await save();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2]).toMatchObject({ tax_kind: 'exempt' });
  expect(Object.keys(sent[2]!)).toEqual(expect.not.arrayContaining(['is_housing', 'builds_it_all', 'material_share']));
});

test('an exempt project recommends its licence, and a general one does not', async ({ page }) => {
  await enter(page);
  let tax_kind = 'exempt';
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: { ...detail, tax_kind } }));
  await page.goto(`/proyectos/${garcia.id}`);
  await expect(page.getByText(licence)).toBeVisible();
  tax_kind = 'general';
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Datos de la obra' })).toBeVisible();
  await expect(page.getByText(licence)).toHaveCount(0);
});

test('the data of a project is edited with its version', async ({ page }) => {
  await enter(page);
  const sent: Record<string, unknown>[] = [];
  await page.route(`**/api/projects/${garcia.id}`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: detail });
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: detail });
  });
  await page.goto(`/proyectos/${garcia.id}`);
  await page.getByRole('link', { name: 'Editar datos' }).click();
  await expect(page.getByLabel('Nombre')).toHaveValue('Casa García');
  const tops = await Promise.all(['Inicio', 'Días'].map(async (label) => (await page.getByLabel(label).boundingBox())!.y));
  expect(tops[1], 'the hint under one field does not move the other').toBe(tops[0]);
  await page.getByLabel('Días').fill('120');
  await page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(`/proyectos/${garcia.id}`);
  expect(sent).toEqual([{ version: 3, name: 'Casa García', location: 'Pachuca', start_date: '2026-01-05', execution_days: 120, description: '', payment_terms: '' }]);
});

test('finishing a project says what is missing and asks why, and only an admin reopens it', async ({ page }) => {
  await enter(page);
  let status = 'active';
  const sent: Record<string, unknown>[] = [];
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: { ...detail, status, status_reason: status === 'active' ? null : 'Se entregó' } }));
  await page.route(`**/api/projects/${garcia.id}/summary`, (route) => route.fulfill({ json: money }));
  await page.route(`**/api/projects/${garcia.id}/members`, (route) => route.fulfill({ json: { version: 3, members: [maria], available: [luis] } }));
  await page.route('**/api/receivables?*', (route) => route.fulfill({ json: { data: [], next_cursor: null, totals: { pending: { count: 1, cents: 30_044_00 } } } }));
  await page.route('**/api/purchase-orders?*', (route) => route.abort());
  await page.route(`**/api/projects/${garcia.id}/status`, (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    if (!body.reason) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa el cambio de estado.', fields: { reason: 'Escribe el motivo.' } } } });
    status = body.status;
    return route.fulfill({ json: detail });
  });
  await page.goto(`/proyectos/${garcia.id}`);
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(page.getByText(/Mientras esté suspendida no se pasa lista/)).toBeVisible();
  await page.getByRole('radio', { name: 'Terminar' }).check();
  for (const text of ['Ejecutado al 38%', 'Falta el 62% por ejecutar', 'Por cobrar $30,044.00', 'No pudimos revisar todo lo que falta.']) await expect(page.getByText(text)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await expect(page.getByRole('link', { name: /Por cobrar/ })).toHaveAttribute('href', `/finanzas/cobro?obra=${garcia.id}`);
  await page.getByRole('button', { name: 'Terminar de todos modos' }).click();
  await expect(page.getByText('Escribe el motivo.')).toBeVisible();
  await page.getByLabel('Motivo').fill('Se entregó');
  await page.getByRole('button', { name: 'Terminar de todos modos' }).click();
  await expect(page.getByText('Terminamos la obra.')).toBeVisible();
  await expect(page.getByText('Terminada', { exact: true })).toBeVisible();
  expect(sent.at(-1)).toEqual({ status: 'completed', reason: 'Se entregó' });
  await expect(page.getByRole('button', { name: 'Cambiar estado' })).toHaveCount(0);
  await enter(page, 'admin');
  await page.reload();
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(page.getByRole('radio')).toHaveCount(1);
  await expect(page.getByRole('radio', { name: 'Reactivar' })).toBeChecked();
});

test('a project offers its shortcuts by role and state, and the budget on a desktop', async ({ page, isMobile }) => {
  await enter(page);
  let status = 'active';
  const line = { id: null, name: 'Sin partida', budget_cents: 0, spent_cents: 9_00, committed_cents: 0, available_cents: -9_00, status: 'over' };
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: { ...detail, status } }));
  await page.route(`**/api/projects/${garcia.id}/summary`, (route) => route.fulfill({ json: money }));
  await page.route(`**/api/projects/${garcia.id}/budget-report`, (route) => route.fulfill({ json: { project: garcia, lines: [line], totals: line } }));
  await page.route(`**/api/projects/${garcia.id}/members`, (route) => route.fulfill({ json: { version: 3, members: [maria], available: [] } }));
  await page.goto(`/proyectos/${garcia.id}`);
  const link = (name: string) => page.getByRole('link', { name, exact: true }).filter({ visible: true });
  const estimate = link(isMobile ? 'Estimación' : 'Nueva estimación');
  await expect(estimate).toHaveAttribute('href', `/estimaciones/nueva?obra=${garcia.id}`);
  if (isMobile) await expect(link('Gasto')).toHaveAttribute('href', `/finanzas/gasto?obra=${garcia.id}`);
  else {
    await expect(link('Editar presupuesto')).toHaveAttribute('href', `/proyectos/${garcia.id}/presupuesto/editar`);
    await expect(page.getByRole('table', { name: 'Presupuesto por partida' })).toBeVisible();
    await expect(link('Gasto')).toHaveCount(0);
  }
  expect(await violations(page)).toEqual([]);

  status = 'suspended';
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Datos de la obra' })).toBeVisible();
  await expect(estimate).toHaveCount(0);
  if (isMobile) await expect(link('Gasto')).toHaveCount(1);
  status = 'cancelled';
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Datos de la obra' })).toBeVisible();
  await expect(link('Gasto')).toHaveCount(0);
  status = 'active';
  await enter(page, 'accountant');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Datos de la obra' })).toBeVisible();
  await expect(estimate).toHaveCount(0);
  await expect(link('Editar presupuesto')).toHaveCount(0);
});

test('a project has its drawing and sections as rows on a phone, and its header and cards on a desktop', async ({ page, isMobile }) => {
  await enter(page);
  const line = { id: null, name: 'Sin partida', budget_cents: 0, spent_cents: 9_00, committed_cents: 0, available_cents: -9_00, status: 'over' };
  const base = `**/api/projects/${garcia.id}`;
  await page.route(base, (route) => route.fulfill({ json: detail }));
  const parts = { summary: money, 'budget-report': { project: garcia, lines: [line], totals: line }, members: { version: 3, members: [maria] }, employees: { version: 3, employees: [maria, luis] } };
  for (const [part, json] of Object.entries(parts)) await page.route(`${base}/${part}`, (route) => route.fulfill({ json }));
  await page.route('**/api/purchase-orders?*', (route) => route.fulfill({ json: { data: [], next_cursor: null, counts: { pending_approval: 1, to_receive: 1 } } }));
  await page.route('**/api/estimates?*', (route) => route.fulfill({ json: { data: [], next_cursor: null, counts: { draft: 1, sent: 1, approved: 1, rejected: 0, paid: 0, cancelled: 0 } } }));
  await page.goto(`/proyectos/${garcia.id}`);
  const tabs = page.getByRole('navigation', { name: 'Secciones de la obra' });
  await expect(page.getByRole('heading', { name: 'Datos de la obra' })).toBeVisible();
  const report = page.getByRole('link', { name: /^Reporte de obra/ });
  await expect(report).toHaveAttribute('href', `/reportes/obra?obra=${garcia.id}`);
  if (isMobile) {
    await expect(page.locator('img[src="/ilustraciones/casa.svg"]')).toBeVisible();
    await expect(tabs.getByRole('link')).toHaveText(['Resumen', 'Presupuesto', 'Gastos', 'Bitácora']);
    await expect(page.getByText(/^Familia García · (día|empieza)/).filter({ visible: true })).toBeVisible();
    for (const [name, path] of [['Personal 2 personas asignadas', '/personal'], ['Pedidos 2 abiertos', '/pedidos'], ['Estimaciones 2 emitidas', '/estimaciones'], ['Fotos Fotos de avance', '/fotos']]) await expect(page.getByRole('link', { name: new RegExp(name!.replace(' ', '\\s*')) })).toHaveAttribute('href', `/proyectos/${garcia.id}${path}`);
    await expect(report).toContainText('PDF para el cliente');
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  } else {
    await expect(page.locator('img[src="/ilustraciones/casa.svg"]')).toHaveCount(0);
    await expect(tabs.getByRole('link')).toHaveCount(8);
    await expect(seen(page, 'Familia García · Pachuca · Inició el 5 ene 2026 · 90 días')).toBeVisible();
    for (const name of ['Avance', 'Dinero de la obra', 'Presupuesto por partida']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(seen(page, 'Importes en MXN')).toBeVisible();
    await expect(page.getByText('El contrato va sin IVA. El presupuesto y el costo solo suman el IVA que no se recupera.')).toBeVisible();
    const state = await seen(page, 'Activa').boundingBox();
    expect(state!.y).toBeLessThan((await tabs.boundingBox())!.y);
    await expect(page.getByRole('link', { name: /personas asignadas/ })).toHaveCount(0);
  }
  await expect(tabs.getByRole('link', { name: 'Resumen' })).toHaveCSS('border-bottom-width', '3px');
  await expect(tabs.getByRole('link', { name: 'Resumen' })).toHaveCSS('border-top-width', '0px');
  expect(await violations(page)).toEqual([]);
});

test('a suspension has its usual reasons, a cancellation says what was collected, and what is missing has its list', async ({ page }) => {
  await enter(page);
  const sent: unknown[] = [];
  await page.route(`**/api/projects/${garcia.id}`, (route) => route.fulfill({ json: detail }));
  await page.route(`**/api/projects/${garcia.id}/summary`, (route) => route.fulfill({ json: money }));
  await page.route('**/api/receivables?*', (route) => route.fulfill({ json: { data: [], next_cursor: null, totals: { pending: { count: 0, cents: 0 } } } }));
  await page.route('**/api/purchase-orders?*', (route) => route.fulfill({ json: { data: [{ id: 'p', folio: 'PED-2026-0045' }], next_cursor: null } }));
  await page.route(`**/api/projects/${garcia.id}/status`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: detail });
  });
  await page.goto(`/proyectos/${garcia.id}`);
  const open = () => page.getByRole('button', { name: 'Cambiar estado' }).click();
  await open();
  const reason = page.getByLabel('Motivo', { exact: true });
  await expect(reason.locator('option')).toHaveText(['Elige uno', 'Falta de pago', 'Clima', 'Permisos', 'Otro']);
  await expect(reason).toHaveValue(''); // nobody saves a reason without choosing it
  expect(await violations(page)).toEqual([]);
  await reason.selectOption('Clima');
  await page.getByRole('button', { name: 'Suspender obra' }).click();
  await open();
  await reason.selectOption('Otro');
  await page.getByLabel('Otro motivo').fill('Huelga');
  await page.getByRole('button', { name: 'Suspender obra' }).click();
  await expect.poll(() => sent).toEqual([{ status: 'suspended', reason: 'Clima' }, { status: 'suspended', reason: 'Huelga' }]);

  await open();
  await page.getByRole('radio', { name: 'Cancelar' }).check();
  await expect(page.getByText('La obra ya tiene cobros por $300,000.00 y gastos registrados. Se conservan para tus reportes.')).toBeVisible();
  await page.getByRole('radio', { name: 'Terminar' }).check();
  await expect(page.getByRole('link', { name: /1 pedido por recibir/ })).toHaveAttribute('href', `/proyectos/${garcia.id}/pedidos`);
  await expect(page.getByRole('button', { name: 'Terminar de todos modos' })).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await page.route(`**/api/projects/${garcia.id}/summary`, (route) => route.fulfill({ json: { ...money, physical_progress: '1' } }));
  await page.route('**/api/purchase-orders?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.reload();
  await open();
  await page.getByRole('radio', { name: 'Terminar' }).check();
  await expect(page.getByText('No queda nada pendiente.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Terminar obra' })).toBeVisible();
});

test('on a phone the search takes its row, with the filter beside it', async ({ page, isMobile }) => {
  await enter(page);
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [garcia], next_cursor: null, counts } }));
  await page.goto('/proyectos');
  await expect(page.getByRole('link', { name: 'Casa García' })).toBeVisible();
  const box = async (name: string) => (await (name ? page.getByRole('button', { name }) : page.getByRole('searchbox')).boundingBox())!;
  if (!isMobile) return expect((await box('')).width).toBeLessThan(400);
  await page.getByRole('button', { name: 'Suspendidas' }).click();
  for (const width of [412, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(async () => { // the row may still be moving between the two measures
      const [search, filter] = [await box(''), await box('Filtrar (1)')];
      expect(Math.abs(search.y + search.height - filter.y - filter.height)).toBeLessThan(1);
      expect([search.x, filter.x + filter.width].map(Math.round)).toEqual([16, width - 16]);
      expect(filter.x - search.x - search.width).toBeLessThan(20);
    }).toPass({ timeout: 20_000 });
  }
});

for (const [path, api] of [['/clientes', 'clients'], ['/proveedores', 'suppliers'], ['/finanzas/movimientos', 'transactions']] as const) {
  test(`on a phone the search of ${path} has its filter beside it too`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the row of a phone');
    await enter(page);
    await page.route(`**/api/${api}?*`, (route) => route.fulfill({ json: { data: [], next_cursor: null, categories: [] } }));
    await page.goto(path);
    const [search, filter] = [page.getByRole('searchbox'), page.getByRole('button', { name: /^Filtrar/ })];
    await expect(filter).toBeVisible();
    for (const width of [412, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(async () => {
        const [one, other] = [(await search.boundingBox())!, (await filter.boundingBox())!];
        expect(Math.abs(one.y + one.height - other.y - other.height)).toBeLessThan(1);
        expect([one.x, other.x + other.width].map(Math.round)).toEqual([16, width - 16]);
      }).toPass({ timeout: 20_000 });
    }
  });
}
