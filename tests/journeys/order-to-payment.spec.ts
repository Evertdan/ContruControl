import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { addProject, api, expectFacts, expectText, joinCompany, openCompany, row, saved, seen } from './company';

const supplier = 'Materiales del Centro';
const materials = [{ name: 'Cemento gris', unit: 'bulto', price_cents: 187_35, option: 'Cemento gris, bulto', quantity: '75' }, { name: 'Arena', unit: 'm³', price_cents: 433_33, option: 'Arena, m³', quantity: '12.5' }];

/** A supplier that sells two materials of the inventory. */
async function addSupplier(page: Page) {
  const supplier_id = randomUUID();
  await api(page, 'POST', '/api/suppliers', { id: supplier_id, name: supplier, contact_name: 'Rosa Díaz', phone: '5500000002' });
  for (const { name, unit, price_cents } of materials) {
    const material_id = randomUUID();
    await api(page, 'POST', '/api/materials', { id: material_id, name, unit });
    await api(page, 'POST', '/api/products', { id: randomUUID(), supplier_id, material_id, name, unit, price_cents });
  }
}

const isWide = (page: Page) => page.viewportSize()!.width >= 1024;

/** Opens the form of a delivery from its order. What is still missing comes written. */
async function openDelivery(page: Page, order: string, missing: Record<string, string>) {
  await page.goto(order);
  if (isWide(page)) await seen(page, 'button', 'Registrar entrega').click();
  else {
    await seen(page, 'link', 'Registrar entrega').click();
    await page.waitForURL('**/pedidos/recibir?**');
  }
  // A desktop fills a panel over the order, where each field names its material.
  for (const [name, quantity] of Object.entries(missing)) await expect(page.getByRole('region', { name }).getByLabel(isWide(page) ? `${name}, llegó` : 'En buen estado')).toHaveValue(quantity);
}

async function confirmDelivery(page: Page) {
  await page.getByRole('button', { name: isWide(page) ? 'Registrar' : 'Confirmar entrega', exact: true }).click();
  await expect(page.getByText('El inventario ya se actualizó.')).toBeVisible();
}

async function expectStock(page: Page, stock: Record<string, string>) {
  await page.goto('/inventario');
  for (const [name, quantity] of Object.entries(stock)) await expect(row(page, name)).toContainText(quantity);
}

/** Pays the whole account of this amount. */
async function pay(page: Page, amount: string) {
  await page.goto('/finanzas/pagar');
  await row(page, amount).getByRole('link', { name: new RegExp(supplier) }).first().click();
  await page.waitForURL(/\/pagar\/[\w-]{36}$/);
  await expectFacts(page, 'Saldo', { Total: amount, Pagado: '$0.00', Saldo: amount });
  await seen(page, 'link', 'Registrar pago').click();
  await page.waitForURL('**/registrar');
  await expect(page.getByLabel('¿Cuánto pagaste?')).toHaveValue(amount.replace('$', ''));
  await page.getByRole('radio', { name: 'Sí' }).check();
  await page.getByRole('button', { name: 'Registrar pago' }).click();
  await expect(page.getByText(`La cuenta de ${supplier} quedó pagada por ${amount}.`)).toBeVisible();
}

test('order, authorization, a short delivery, the rest, inventory and payment', async ({ page, browser }) => {
  const company = await openCompany(page, 'Roberto López', 'Constructora Recorrido');
  const project = await addProject(page, 'Familia Nieto', { name: 'Casa Nieto', contract_cents: 100_000_00, advance_rate: '0' }, [{ name: 'Muros', unit: 'm2', quantity: '100', unit_price_cents: 1_000_00 }]);
  await addSupplier(page);
  const resident = await joinCompany(page, browser, 'Luis Hernández', 'resident', [project]);

  // The resident orders above both limits: $2,000 and $20,000.
  await resident.goto('/pedidos');
  await seen(resident, 'link', 'Nuevo pedido').click();
  await resident.waitForURL('**/pedidos/nuevo');
  await resident.getByLabel('Proveedor', { exact: true }).selectOption(supplier);
  await resident.getByLabel('Para', { exact: true }).selectOption('Casa Nieto');
  for (const { name, option, quantity } of materials) {
    await resident.getByRole('button', { name: 'Agregar material' }).click();
    const panel = resident.getByRole('dialog', { name: 'Agregar material' });
    await panel.getByLabel('Material', { exact: true }).selectOption(option);
    await panel.getByLabel('Cantidad').fill(quantity);
    await panel.getByLabel('Partida').selectOption('Obra negra');
    await panel.getByRole('button', { name: 'Agregar' }).click();
    await expect(resident.getByRole('row').filter({ hasText: name })).toBeVisible();
  }
  await expectFacts(resident, 'Total', { Subtotal: '$19,467.88', 'IVA 16%': '$3,114.86', Total: '$22,582.74' });
  await expect(resident.getByText('Pasa de $20,000. Lo autoriza un administrador.')).toBeVisible();
  await resident.getByRole('button', { name: 'Crear pedido' }).click();
  await resident.waitForURL(/\/pedidos\/[\w-]{36}$/);
  const order = resident.url();
  await expectText(resident, 'Por autorizar');
  await expect(resident.getByText('Lo autoriza un Admin.')).toBeVisible();
  for (const name of ['Autorizar', 'Registrar entrega']) await expect(resident.getByText(name, { exact: true })).toHaveCount(0);

  // The Admin authorizes it.
  await page.goto('/pedidos');
  await row(page, '$22,582.74').getByRole('link').click();
  await page.waitForURL(order);
  await page.getByRole('button', { name: 'Autorizar' }).click();
  await page.getByRole('dialog', { name: '¿Autorizar este pedido?' }).getByRole('button', { name: 'Autorizar' }).click();
  await expectText(page, 'Por recibir');

  // A part arrives, and some of it damaged.
  await openDelivery(resident, order, { 'Cemento gris': '75', Arena: '12.5' });
  if (isWide(resident)) await resident.getByText('Con daños').click();
  await resident.getByRole('region', { name: 'Cemento gris' }).getByLabel('buen estado').fill('40');
  const sand = resident.getByRole('region', { name: 'Arena' });
  await sand.getByLabel('buen estado').fill('7.8');
  await sand.getByLabel('Dañado').fill('1.2');
  await expect(sand.getByText('Faltan 4.7 m³.')).toBeVisible();
  await confirmDelivery(resident);
  await resident.goto(order);
  await expectText(resident, 'Recibido en parte');
  await expect(resident.getByText('Llegó el 55% de lo que se pidió.')).toBeVisible();
  await expectStock(resident, { 'Cemento gris': '40 bultos', Arena: '7.8 m³' });
  await page.goto('/finanzas/pagar');
  await expectFacts(page, undefined, { Debes: '$12,613.81' });
  await page.goto(`/proyectos/${project}`);
  // Both add up to the order, without VAT, to the cent.
  await expectFacts(page, /^Dinero/, { Ejercido: '$10,873.97', Comprometido: '$8,593.91' });

  // Then the rest, with what came damaged before.
  await openDelivery(resident, order, { 'Cemento gris': '35', Arena: '4.7' });
  await confirmDelivery(resident);
  await resident.goto(order);
  await expectText(resident, 'Recibido');
  await expect(resident.getByRole(isWide(resident) ? 'button' : 'link', { name: 'Registrar entrega' })).toHaveCount(0);
  await expectStock(resident, { 'Cemento gris': '75 bultos', Arena: '12.5 m³' });
  await resident.context().close();
  await page.goto('/finanzas/pagar');
  await expectFacts(page, undefined, { Debes: '$22,582.74' });

  // Each delivery is paid, and the project does not cost more for it.
  await pay(page, '$12,613.81');
  await pay(page, '$9,968.93');
  await page.goto('/finanzas/pagar');
  await expect(page.getByText('No debes nada')).toBeVisible();
  await page.goto(`/proyectos/${project}`);
  await expectFacts(page, /^Dinero/, { Ejercido: '$19,467.88', Comprometido: '$0.00' });
  await expectFacts(page, 'Flujo de efectivo, con IVA', { Entró: '$0.00', Salió: '$22,582.74' });

  // What stayed in the base, to the cent.
  const amounts = (of: string) => ['subtotal', 'tax', 'total'].map((name) => `${of}.${name}_cents::int as ${name}`).join(', ');
  const [first, second] = [{ subtotal: 10_873_97, tax: 1_739_84, total: 12_613_81 }, { subtotal: 8_593_91, tax: 1_375_02, total: 9_968_93 }];
  expect(await saved(company, `select o.status, o.required_approver, o.approved_by <> o.created_by as is_other, ${amounts('o')} from purchase_orders o`)).toEqual([{ status: 'received', required_approver: 'admin', is_other: true, subtotal: 19_467_88, tax: 3_114_86, total: 22_582_74 }]);
  expect(await saved(company, 'select o.product_name as name, i.ok_quantity::float as ok, i.damaged_quantity::float as damaged, i.missing_quantity::float as missing, i.total_cents::int as total, s.quantity::float as stocked, c.amount_cents::int as cost, r.needs_review from reception_items i join receptions r on r.id = i.reception_id join purchase_order_items o on o.id = i.order_item_id left join stock_movements s on s.reception_item_id = i.id left join cost_entries c on c.source_id = i.id order by r.received_at, o.position')).toEqual([
    { name: 'Cemento gris', ok: 40, damaged: 0, missing: 35, total: 7_494_00, stocked: 40, cost: 7_494_00, needs_review: false },
    { name: 'Arena', ok: 7.8, damaged: 1.2, missing: 3.5, total: 3_379_97, stocked: 7.8, cost: 3_379_97, needs_review: false },
    { name: 'Cemento gris', ok: 35, damaged: 0, missing: 0, total: 6_557_25, stocked: 35, cost: 6_557_25, needs_review: false },
    { name: 'Arena', ok: 4.7, damaged: 0, missing: 0, total: 2_036_66, stocked: 4.7, cost: 2_036_66, needs_review: false },
  ]);
  expect(await saved(company, `select p.status, p.paid_cents::int as paid, ${amounts('p')} from payables p join receptions r on r.id = p.reception_id order by r.received_at`)).toEqual([{ status: 'paid', paid: 12_613_81, ...first }, { status: 'paid', paid: 9_968_93, ...second }]);
  expect(await saved(company, `select t.type, t.category, t.status, t.project_id, ${amounts('t')}, t.total_cents = p.amount_cents as is_same from transactions t left join payable_payments p on p.id = t.source_id order by t.folio`))
    .toEqual([first, second].map((one) => ({ type: 'expense', category: 'materials', status: 'approved', project_id: project, ...one, is_same: true })));
  // Nothing else costs, moves the stock or was paid.
  expect(await saved(company, 'select (select count(*) from cost_entries)::int as costs, (select count(*) from stock_movements)::int as movements, (select count(*) from payable_payments)::int as payments')).toEqual([{ costs: 4, movements: 4, payments: 2 }]);
});
