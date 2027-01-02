import { expect, type Locator, type Page, test } from '@playwright/test';
import { givesFocusBack, legible as violations } from './legible';

const id = '60000000-0000-4000-8000-000000000001';
const movement = {
  id, folio: 'MOV-2026-0001', version: 3, type: 'expense', status: 'approved', category: 'materials', description: 'Cemento, 50 bultos', occurred_on: '2026-01-18', subtotal_cents: 7_974_14, tax_cents: 1_275_86, total_cents: 9_250_00,
  payment_method: 'transfer', has_invoice: true, source_type: 'direct', created_by: 'luis', project_id: 'p', budget_category_id: 'l', required_approver: null, decision_reason: null, cost_cents: undefined,
  names: { project: 'Casa García', supplier: 'Materiales del Centro', author: 'Luis Hernández', decider: 'María Pérez' }, budget_line: { name: 'Estructura', budget_cents: 95_000_00, spent_cents: 9_250_00 },
  files: [{ id: 'f1', name: 'ticket.jpg', type: 'image/jpeg', status: 'ready' }, { id: 'f2', name: 'factura.xml', type: 'application/xml', status: 'ready' }, { id: 'f3', name: 'otra.jpg', type: 'image/jpeg', status: 'pending' }],
};
type Shown = Partial<Record<keyof typeof movement, unknown>>;
/** The server answers with `saved`, which each test can change. */
async function open(page: Page, role: string, saved: { movement: Shown }) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'yo', profile: { name: 'María' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p'], limits: { auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00 } } } }));
  await page.route(`**/api/transactions/${id}`, (route) => route.fulfill({ json: { ...movement, ...saved.movement } }));
  await page.route('**/api/files/*', async (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"/>' }));
  await page.goto(`/finanzas/${id}`);
  await expect(page.getByRole('heading', { name: 'Datos' })).toBeVisible();
}
/** The two buttons of a footer share their row, without touching. */
async function sideBySide(first: Locator, second: Locator) {
  await expect(second).toBeVisible();
  const [left, right] = await Promise.all([first.boundingBox(), second.boundingBox()]);
  expect(right!.y).toBe(left!.y);
  expect(right!.x - left!.x - left!.width).toBeGreaterThanOrEqual(8);
}

test('a movement shows its data and receipts, and is cancelled with a reason', async ({ page, isMobile }) => {
  const saved: { movement: Shown } = { movement: {} };
  await open(page, 'admin', saved);
  for (const text of ['$7,974.14', '$1,275.86', '$9,250.00', 'Aprobado']) await expect(page.getByText(text, { exact: true }).filter({ visible: true })).toBeVisible();
  for (const text of ['Estructura', 'Materiales del Centro', 'Transferencia', 'Sí, XML adjunto', 'Luis Hernández', 'María Pérez']) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByAltText('Abrir ticket.jpg')).toBeVisible();
  await expect(page.getByRole('link', { name: 'factura.xml' })).toHaveAttribute('href', `/finanzas/${id}/comprobante/f2`);
  await expect(page.getByText('Todavía no termina de subir desde el teléfono de quien lo tomó.')).toBeVisible();
  expect(await violations(page)).toEqual([]);

  const asked: unknown[] = [];
  await page.route(`**/api/transactions/${id}/cancel`, (route) => {
    asked.push(route.request().postDataJSON());
    if (asked.length === 1) return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa el motivo.', fields: { reason: 'Escribe el motivo, de al menos 3 letras.' } } } });
    saved.movement = { status: 'cancelled', decision_reason: 'Se registró dos veces' };
    return route.fulfill({ json: {} });
  });
  const options = page.getByRole('button', { name: 'Más opciones' });
  if (isMobile) {
    await expect(page.getByRole('region', { name: 'Importe' }).filter({ visible: true })).toHaveClass(/cc-hero/);
    await options.click();
    const rows = page.getByRole('dialog', { name: 'Cemento, 50 bultos' });
    await expect(rows.getByRole('link', { name: 'Ver comprobante ticket.jpg' })).toHaveAttribute('href', `/finanzas/${id}/comprobante/f1`);
    await expect(rows.getByRole('button', { name: 'Pedir corrección Escribe qué hay que corregir' })).toBeVisible();
    await expect(rows.getByRole('button', { name: 'Cancelar gasto Queda en el historial' })).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await rows.getByRole('button', { name: 'Cerrar' }).click();
  } else await expect(options).toBeHidden();
  await expect(page.getByRole('button', { name: 'Cancelar gasto' })).toHaveCount(1);
  const isBesideTitle = await page.locator('.cc-shell__title').getByRole('button', { name: 'Cancelar gasto' }).isVisible();
  expect(isBesideTitle).toBe(!isMobile);
  await page.getByRole('button', { name: 'Cancelar gasto' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Se quitan $9,250.00 de los gastos de Casa García.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Cancelar gasto' }).click();
  await expect(sheet.getByText('Escribe el motivo, de al menos 3 letras.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await sheet.getByLabel('Motivo').fill('Se registró dos veces');
  await sheet.getByRole('button', { name: 'Cancelar gasto' }).click();
  await expect(page.getByText('Motivo: Se registró dos veces')).toBeVisible();
  await expect(page.getByText('Cancelado', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar gasto' })).toHaveCount(0);
  expect(asked[1]).toEqual({ version: 3, reason: 'Se registró dos veces' });
});

test('only who corrects the books cancels, and never what comes from a payment', async ({ page }) => {
  await open(page, 'resident', { movement: { budget_line: undefined } });
  await expect(page.getByRole('button', { name: 'Cancelar gasto' })).toHaveCount(0);
  await expect(page.getByText('Partida')).toHaveCount(0);
  await page.unrouteAll();
  await open(page, 'accountant', { movement: { source_type: 'payable_payment' } });
  await expect(page.getByText('Este movimiento viene de otro registro.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar gasto' })).toHaveCount(0);
});

const pending = { status: 'pending', total_cents: 24_350_00, subtotal_cents: 20_991_38, tax_cents: 3_358_62, cost_cents: 20_991_38, required_approver: 'manager', budget_line: { name: 'Cimentación', budget_cents: 95_000_00, spent_cents: 98_500_00 }, names: { ...movement.names, decider: null } };

test('the impact and the amount agree with what the project will be charged', async ({ page }) => {
  const budget_line = { ...pending.budget_line, spent_cents: 73_000_00 };
  await open(page, 'manager', { movement: { ...pending, budget_line } });
  await expect(page.getByRole('heading', { name: 'Impacto en Cimentación' })).toBeVisible();
  await expect(page.getByText('Con este gasto')).toHaveCount(0);
  await expect(page.getByText('A la obra se le carga el total')).toHaveCount(0);
  await page.unrouteAll();
  await open(page, 'manager', { movement: { ...pending, budget_line, payment_method: 'cash', cost_cents: 24_350_00 } });
  await expect(page.getByText('Con este gasto se excederá por $2,350.00.')).toBeVisible();
  await expect(page.getByText('A la obra se le carga el total, porque su IVA no se recupera.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('who can approve sees the impact, and rejects with a reason or approves', async ({ page, isMobile }) => {
  const saved: { movement: Shown } = { movement: pending };
  await open(page, 'manager', saved);
  const press = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'Impacto en Cimentación' })).toBeVisible();
  for (const text of ['Ya excedida por', '$3,500.00', 'Con este gasto subirá más.']) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByText('Lo pide Luis Hernández · Casa García · 18 ene 2026').filter({ visible: true })).toBeVisible();
  const top = async (name: string) => (await page.getByRole('heading', { name }).boundingBox())!.y;
  if (isMobile) {
    expect(await top('Impacto en Cimentación')).toBeLessThan(await top('Comprobante'));
    expect(await top('Comprobante')).toBeLessThan(await top('Datos'));
  }
  expect(await violations(page)).toEqual([]);
  if (isMobile) await sideBySide(page.getByRole('button', { name: 'Rechazar', exact: true }).filter({ visible: true }), page.getByRole('button', { name: 'Autorizar', exact: true }).filter({ visible: true }));
  const asked: unknown[] = [];
  await page.route(`**/api/transactions/${id}/decide`, (route) => {
    const answer = route.request().postDataJSON();
    asked.push(answer);
    saved.movement = { ...pending, status: answer.decision, decision_reason: answer.reason ?? null };
    return route.fulfill({ json: {} });
  });
  await press('Rechazar');
  await page.getByRole('radio', { name: 'Precio alto' }).check();
  await page.getByLabel('Mensaje para Luis').fill('Pide otra cotización, por favor.');
  expect(await violations(page)).toEqual([]);
  await press('Rechazar gasto');
  await expect(page.getByText('Rechazamos el gasto. Luis verá el motivo y podrá corregirlo.')).toBeVisible();
  saved.movement = pending;
  await page.reload();
  await press('Autorizar');
  await expect(page.getByRole('heading', { name: 'Gasto autorizado' })).toBeVisible();
  await expect(page.getByText('Se cargó a Casa García.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver a Finanzas' })).toHaveAttribute('href', '/finanzas');
  await expect(page.getByRole('link', { name: 'Ver la obra' })).toHaveAttribute('href', '/proyectos/p');
  expect(await violations(page)).toEqual([]);
  await expect(page.getByRole('button', { name: 'Autorizar', exact: true })).toHaveCount(0);
  expect(asked).toEqual([{ version: 3, decision: 'rejected', reason: 'Precio alto: Pide otra cotización, por favor.' }, { version: 3, decision: 'approved' }]);
});

test('a manager does not decide their own expense, nor one that needs an Admin', async ({ page }) => {
  for (const change of [{ created_by: 'yo' }, { required_approver: 'admin' }]) {
    await page.unrouteAll();
    await open(page, 'manager', { movement: { ...pending, ...change } });
    await expect(page.getByRole('button', { name: 'Autorizar', exact: true })).toHaveCount(0);
  }
  await expect(page.getByText('Solo un administrador puede autorizarlo.')).toBeVisible();
});

test('a manager asks for a correction of an approved one', async ({ page, isMobile }) => {
  const saved: { movement: Shown } = { movement: {} };
  await open(page, 'manager', saved);
  let asked: unknown;
  await page.route(`**/api/transactions/${id}/request-correction`, (route) => {
    asked = route.request().postDataJSON();
    saved.movement = { status: 'cancelled', decision_reason: 'Comprobante: La foto no se lee' };
    return route.fulfill({ json: {} });
  });
  if (isMobile) await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('button', { name: 'Pedir corrección' }).click();
  await page.getByRole('radio', { name: 'Comprobante' }).check();
  await page.getByLabel('Mensaje para Luis (opcional)').fill('La foto no se lee');
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Le pedimos a Luis que lo corrija.')).toBeVisible();
  expect(asked).toEqual({ version: 3, wrong: 'receipt', note: 'La foto no se lee' });
  await page.unrouteAll();
  await open(page, 'manager', { movement: { total_cents: 20_000_01 } });
  await expect(page.getByRole('button', { name: 'Pedir corrección' })).toHaveCount(0);
});

test('whoever captured a rejected expense corrects it and sends it again', async ({ page }) => {
  const project = { id: '30000000-0000-4000-8000-000000000001', name: 'Casa García', status: 'active' };
  const saved: { movement: Shown } = { movement: { status: 'rejected', created_by: 'yo', project_id: project.id, budget_category_id: null, decision_reason: 'Importe: No coincide con el ticket' } };
  await page.route('**/api/sync/pull**', (route) => route.fulfill({ json: { changes: [{ type: 'project', id: project.id, operation: 'upsert', record: project }], next_cursor: 'c1', has_more: false, project_ids: [project.id], is_first: true } }));
  let asked: unknown;
  await page.route(`**/api/transactions/${id}/resubmit`, (route) => {
    asked = route.request().postDataJSON();
    saved.movement = { ...saved.movement, status: 'pending', required_approver: 'manager', decision_reason: null, total_cents: 8_120_00 };
    return route.fulfill({ json: {} });
  });
  await open(page, 'resident', saved);
  await page.getByRole('link', { name: 'Corregir y reenviar' }).click();
  await expect(page.getByLabel('¿Cuánto pagaste?')).toHaveValue('9,250.00');
  await expect(page.getByLabel('Obra', { exact: true })).toHaveValue(project.id);
  await expect(page.getByText('Motivo: Importe: No coincide con el ticket')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('¿Cuánto pagaste?').fill('8,120');
  await page.getByRole('button', { name: 'Enviar a autorizar' }).filter({ visible: true }).click();
  await expect(page.getByText('Lo autoriza el gerente de la obra o un administrador.')).toBeVisible();
  expect(asked).toEqual({ version: 3, total_cents: 8_120_00, has_invoice: true, category: 'materials', payment_method: 'transfer', description: 'Cemento, 50 bultos', occurred_on: '2026-01-18', project_id: project.id, budget_category_id: null });
});

test('an Admin who corrects a rejected expense is not told that it will be approved', async ({ page }) => {
  await open(page, 'admin', { movement: { status: 'rejected', decision_reason: 'Falta el ticket' } });
  await page.getByRole('link', { name: 'Corregir y reenviar' }).click();
  await expect(page.getByText('Vuelve a esperar autorización, aunque el importe sea menor.')).toBeVisible();
  await expect(page.getByText('Como administrador, queda aprobado al guardar.')).toHaveCount(0);
});

test('the movements go by day, and are searched and filtered', async ({ page, isMobile }) => {
  const asked: URLSearchParams[] = [];
  const listed = [{ ...movement, project_name: 'Casa García' }, { ...movement, id: 'i', type: 'income', description: 'Anticipo', total_cents: 45_000_00, project_name: null }];
  await page.route('**/api/projects?**', (route) => route.fulfill({ json: { data: [{ id: 'p', name: 'Casa García' }], next_cursor: null } }));
  await page.route('**/api/transactions?**', (route) => { asked.push(new URL(route.request().url()).searchParams); return route.fulfill({ json: { data: asked.at(-1)!.get('q') ? [] : listed, next_cursor: null } }); });
  await open(page, 'admin', { movement: {} });
  await page.goto('/finanzas/movimientos?status=pending');
  const seen = (text: string) => page.getByText(text, { exact: true }).filter({ visible: true });
  await expect(seen('+$45,000.00')).toBeVisible();
  await expect(seen('−$9,250.00')).toBeVisible();
  if (isMobile) await expect(page.getByRole('heading', { name: '18 ene 2026' })).toBeVisible();
  expect(asked[0]!.get('status')).toBe('pending');
  expect(await violations(page)).toEqual([]);

  await page.getByRole('button', { name: 'Gastos', exact: true }).click();
  await expect.poll(() => asked.at(-1)!.toString()).toBe('type=expense');
  await givesFocusBack(page, page.getByRole('button', { name: 'Filtrar (1)' }));
  await page.getByRole('button', { name: 'Filtrar (1)' }).click();
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await page.getByLabel('Importe desde').fill('500');
  await page.getByLabel('Importe hasta').fill('100');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('Debe ser igual o mayor al importe inicial.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByLabel('Importe hasta').fill('10,000');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect.poll(() => asked.at(-1)!.toString()).toBe('type=expense&project_id=p&min_cents=50000&max_cents=1000000');
  await page.getByRole('button', { name: /^Filtrar/ }).click();
  await page.getByLabel('Desde', { exact: true }).fill('2026-01-01');
  await page.getByLabel('Hasta', { exact: true }).fill('2026-01-31');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('Enero 2026', { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByLabel('Buscar movimiento o folio').fill('grava');
  await expect(page.getByText('Ningún movimiento coincide')).toBeVisible();
});

test('the lines of a project that is not in this device are asked for, and without a signal it says so', async ({ page }) => {
  const asked: URLSearchParams[] = [];
  let hasSignal = true;
  await page.route('**/api/projects?**', (route) => route.fulfill({ json: { data: [{ id: 'p', name: 'Casa García' }, { id: 'q', name: 'Nave Sur' }], next_cursor: null } }));
  await page.route('**/api/projects/*/budget-categories', (route) => (hasSignal ? route.fulfill({ json: { data: route.request().url().includes('/p/') ? [{ id: 'l', name: 'Estructura' }] : [{ id: 'm', name: 'Techos' }] } }) : route.abort()));
  await page.route('**/api/transactions?**', (route) => { asked.push(new URL(route.request().url()).searchParams); return route.fulfill({ json: { data: [], next_cursor: null } }); });
  await open(page, 'admin', { movement: {} });
  await page.goto('/finanzas/movimientos');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  const line = page.getByLabel('Partida', { exact: true });
  await expect(line).toHaveCount(0);
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  await line.selectOption('Estructura');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect.poll(() => asked.at(-1)!.toString()).toBe('project_id=p&budget_category_id=l');
  await page.getByRole('button', { name: 'Filtrar (2)' }).click();
  await expect(line).toHaveValue('l');
  hasSignal = false;
  await page.getByLabel('Obra', { exact: true }).selectOption('Nave Sur');
  await expect(page.getByText('Las partidas de esta obra no están guardadas en este dispositivo. Conéctate a internet para verlas.')).toBeVisible();
  await expect(line).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  hasSignal = true;
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(line.getByRole('option')).toHaveText(['Todas', 'Techos']);
});

test('a receipt is seen, downloaded and shared', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    const shared: string[] = [];
    Object.assign(window, { shared });
    Object.assign(navigator, { canShare: () => true, share: async ({ files }: { files: File[] }) => { shared.push(files[0]!.name); } });
  });
  await open(page, 'admin', { movement: {} });
  await page.getByAltText('Abrir ticket.jpg').click();
  await expect(page.getByAltText('Comprobante ticket.jpg')).toBeVisible();
  await expect(page.getByText('$9,250.00', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Descargar' }).filter({ visible: true })).toHaveAttribute('href', '/api/files/f1?download=true');
  if (isMobile) await sideBySide(page.getByRole('link', { name: 'Descargar' }).filter({ visible: true }), page.getByRole('button', { name: 'Compartir' }).filter({ visible: true }));
  await page.getByRole('button', { name: 'Compartir' }).filter({ visible: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['ticket.jpg']);
  expect(await violations(page)).toEqual([]);
  await page.goto(`/finanzas/${id}/comprobante/f2`);
  await expect(page.getByText('Descárgalo para verlo.')).toBeVisible();
  await page.goto(`/finanzas/${id}/comprobante/f3`);
  await expect(page.getByText('No encontramos este comprobante')).toBeVisible();
});
