import { expect, type Page, test } from '@playwright/test';
import { addProject, expectFacts, expectText, joinCompany, openCompany, row, saved, seen } from './company';

const total = '$3,481.37';
const description = 'Grava y arena para el firme';
// 100 m² at $700.55 are planned: $70,055.00.
const concepts = [{ name: 'Firmes', unit: 'm2', quantity: '100', unit_cost_cents: 700_55, unit_price_cents: 1_000_00 }];

/** The phone already has the screens that open without a signal, and what they show. */
async function waitForTheCopy(page: Page) {
  const kept = () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname)))).flat());
  await expect.poll(kept, { timeout: 60_000 }).toEqual(expect.arrayContaining(['/finanzas', '/finanzas/gasto', '/pendientes']));
  await page.goto('/pendientes');
  await expect(page.getByText(/Última sincronización: hoy/).filter({ visible: true }).first()).toBeVisible();
  await expectText(page, 'Todo está al día');
}

async function expectOwnExpense(page: Page, state: string) {
  await expect(page.getByRole('region', { name: 'Gastos' }).getByRole('listitem')).toHaveCount(1);
  for (const text of [description, total, state]) await expect(row(page, description)).toContainText(text);
}

test('an expense with its photo without a signal, its upload, the authorization and the project', async ({ page, browser, isMobile }) => {
  const company = await openCompany(page, 'Roberto López', 'Constructora Recorrido');
  const project = await addProject(page, 'Familia Nieto', { name: 'Casa Nieto', contract_cents: 100_000_00, advance_rate: '0' }, concepts);
  const resident = await joinCompany(page, browser, 'Luis Hernández', 'resident', [project]);
  await waitForTheCopy(resident);
  const photo = { name: 'ticket.png', mimeType: 'image/png', buffer: await resident.screenshot() };

  // The signal goes away, and the resident pays above the $2,000 that nobody has to authorize.
  await resident.context().setOffline(true);
  await resident.goto('/finanzas');
  await seen(resident, 'link', 'Registrar gasto').click();
  await resident.waitForURL('**/finanzas/gasto');
  await expect(resident.getByLabel('Obra', { exact: true })).toHaveValue(project);
  await resident.getByLabel('¿Cuánto pagaste?').fill('3,481.37');
  await expect(resident.getByText('Pasa de $2,000. Lo autoriza tu gerente.')).toBeVisible();
  await resident.getByRole('radio', { name: 'Materiales' }).check();
  await resident.getByLabel('Descripción').fill(description);
  await resident.getByLabel('¿Tienes factura?').selectOption('Sí, IVA $480.19');
  // Over $2,000 in cash its VAT would be a cost too.
  await resident.getByLabel('Forma de pago').selectOption('Transferencia');
  await resident.getByLabel('Partida (opcional)').selectOption('Obra negra');
  const receipts = resident.getByRole('region', { name: 'Comprobantes' });
  await receipts.getByLabel(isMobile ? 'Tomar foto' : 'Elegir archivo').setInputFiles(photo);
  await resident.getByRole('dialog', { name: 'Revisar foto' }).getByRole('button', { name: 'Usar foto' }).click();
  await expect(receipts.getByRole('listitem')).toHaveText(/ticket\.jpg/);
  await seen(resident, 'button', 'Guardar gasto').click();
  await expect(resident.getByText('Guardado en este dispositivo')).toBeVisible();

  // It stays there when the person moves inside the app, and when it is opened again.
  await resident.getByRole('link', { name: 'Ver mis gastos' }).click();
  await resident.waitForURL('**/finanzas');
  await expectOwnExpense(resident, 'Por subir');
  await resident.reload();
  await expectOwnExpense(resident, 'Por subir');
  await resident.goto('/pendientes');
  const queued = resident.getByRole('region', { name: 'Esperan señal' }).getByRole('listitem');
  await expect(queued).toHaveCount(2);
  await expect(queued.filter({ hasText: `Gasto · ${total}` })).toContainText('Folio pendiente');
  await expect(queued.filter({ hasText: 'Foto del ticket' })).toBeVisible();
  expect(await saved(company, 'select id from transactions')).toEqual([]);

  // The signal comes back, and nobody has to touch anything.
  await resident.context().setOffline(false);
  await expect(resident.getByText(/^Subimos 2 registros a las \d\d:\d\d\.$/)).toBeVisible({ timeout: 60_000 });
  await resident.goto('/finanzas');
  await expectOwnExpense(resident, 'Por autorizar');

  // Until somebody authorizes it, the project does not count it.
  await page.goto(`/proyectos/${project}`);
  await expectFacts(page, /^Dinero/, { 'Costo presupuestado': '$70,055.00', Ejercido: '$0.00', Disponible: '$70,055.00' });
  await expect(page.getByText(`Hay 1 gasto por autorizar: ${total}. Todavía no se suman.`)).toBeVisible();

  // The Admin sees its photo and authorizes it. $3,481.37 / 1.16 = $3,001.18, and $480.19 of VAT.
  await page.goto('/finanzas');
  await row(page, description).getByRole('link').click();
  await page.waitForURL(/\/finanzas\/[\w-]{36}$/);
  await expectFacts(page, 'Importe', { Subtotal: '$3,001.18', IVA: '$480.19', Total: total });
  await expect.poll(() => page.getByRole('img', { name: 'Abrir ticket.jpg' }).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await seen(page, 'button', 'Autorizar').click();
  await expectText(page, 'Gasto autorizado');
  await page.getByRole('link', { name: 'Ver la obra' }).click();
  await page.waitForURL(`**/proyectos/${project}`);
  await expectFacts(page, /^Dinero/, { Ejercido: '$3,001.18', Comprometido: '$0.00', Disponible: '$67,053.82' });
  await expectFacts(page, 'Flujo de efectivo, con IVA', { Salió: total });
  await expect(page.getByText(/por autorizar/)).toHaveCount(0);

  // The phone of the resident also knows, after sending and downloading once more.
  await resident.reload();
  await expectOwnExpense(resident, 'Aprobado');

  // What stayed in the base, once and to the cent.
  expect(await saved(company, 'select type, status, category, project_id, required_approver, has_invoice, decided_by <> created_by as is_other, folio is not null as has_folio, subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total from transactions'))
    .toEqual([{ type: 'expense', status: 'approved', category: 'materials', project_id: project, required_approver: 'manager', has_invoice: true, is_other: true, has_folio: true, subtotal: 3_001_18, tax: 480_19, total: 3_481_37 }]);
  expect(await saved(company, 'select c.project_id, b.name as line, c.source_type, c.source_id = t.id as is_same, c.amount_cents::int as amount from cost_entries c left join budget_categories b on b.id = c.budget_category_id cross join transactions t'))
    .toEqual([{ project_id: project, line: 'Obra negra', source_type: 'transaction', is_same: true, amount: 3_001_18 }]);
  expect(await saved(company, 'select f.original_name as name, f.mime_type as type, f.status, l.entity_type as owner, l.entity_id = t.id as is_same from files f left join file_links l on l.file_id = f.id cross join transactions t'))
    .toEqual([{ name: 'ticket.jpg', type: 'image/jpeg', status: 'ready', owner: 'transaction', is_same: true }]);
  expect(await saved(company, 'select type from sync_operations')).toEqual([{ type: 'transaction.create' }]);
});
