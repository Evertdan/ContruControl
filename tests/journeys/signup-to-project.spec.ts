import { expect, type Page, test } from '@playwright/test';
import { expectFacts, expectText, openCompany, row, saved, seen } from './company';

const concepts = [
  { Concepto: 'Cimentación', Partida: 'Estructura', Cantidad: '12.35', Unidad: 'm³', 'Costo unitario': '1,234.57' },
  { Concepto: 'Muros', Partida: 'Albañilería', Cantidad: '87.5', Unidad: 'm²', 'Costo unitario': '418.33' },
];

async function addConcept(page: Page, concept: Record<string, string>) {
  await seen(page, 'button', 'Concepto nuevo').click();
  const sheet = page.getByRole('dialog', { name: 'Agregar concepto' });
  for (const [label, value] of Object.entries(concept)) await sheet.getByLabel(label, { exact: true }).fill(value);
  await sheet.getByRole('button', { name: 'Agregar', exact: true }).click();
  await expect(sheet).toBeHidden();
}

test('sign up, company, client, quote, link, acceptance and project', async ({ page, browser, isMobile }) => {
  const company = await openCompany(page, 'Roberto López', 'Constructora Recorrido');
  // A phone shows one step of the quote at a time.
  const goOn = async () => { if (isMobile) await seen(page, 'button', 'Continuar').click(); };

  // The client.
  await page.goto('/clientes');
  // A phone opens another screen, and a desktop a panel beside the list.
  await (isMobile ? seen(page, 'link', 'Agregar cliente') : seen(page, 'button', 'Nuevo cliente')).click();
  for (const [label, value] of [['Nombre o razón social', 'Familia Robles'], ['Persona de contacto', 'Elena Robles'], ['Teléfono', '5500000001']] as const) await page.getByLabel(label, { exact: true }).fill(value);
  await seen(page, 'button', /^Guardar( cliente)?$/).click();
  await page.waitForURL('**/clientes');
  await seen(page, 'link', /Familia Robles/).click();
  await page.waitForURL(/\/clientes\/[\w-]{36}$/);

  // The quote: 23.5% over the cost, and 32.5% before starting.
  await seen(page, 'link', 'Nueva cotización').click();
  await page.waitForURL('**/cotizaciones/nueva?**');
  await page.getByLabel('Nombre de la obra').fill('Casa Robles');
  await page.getByLabel('Ubicación').fill('Puebla');
  await goOn();
  for (const concept of concepts) await addConcept(page, concept);
  await goOn();
  await page.getByLabel('Utilidad sobre costo %').fill('23.5');
  await expect(page.getByRole('region', { name: 'Utilidad', exact: true }).locator('dd')).toHaveText(['$51,850.82', '$12,185.10', '19.03 %', '$64,035.92', '$10,245.75', '$74,281.67']);
  await page.getByLabel('Anticipo %').fill('32.5');
  await seen(page, 'button', 'Guardar borrador').click();
  await expect(page.getByText('Total para el cliente: $74,281.67.')).toBeVisible();

  // The link, as whoever sends it copies it.
  await page.getByRole('link', { name: 'Enviar al cliente' }).click();
  await page.waitForURL('**/enviar');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Preparar el envío' }).click();
  await page.getByRole('button', { name: 'Copiar enlace' }).click({ timeout: 60_000 }); // the PDF is made first
  const sent = page.getByRole('dialog', { name: '¿Ya la enviaste?' });
  await expect(sent).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await sent.getByRole('button', { name: 'Sí, ya la envié' }).click();
  await expect(page.getByText('Cotización enviada')).toBeVisible();

  // The client opens it in another browser, without an account, and accepts it.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByRole('heading', { level: 1, name: 'Casa Robles' })).toBeVisible();
  await expect(visitor.getByRole('article').locator('dd')).toHaveText(['$64,035.92', '$10,245.75', '$74,281.67']);
  for (const price of ['$1,524.69', '$18,829.92', '$516.64', '$45,206.00']) await expectText(visitor, price);
  // What it costs is only for the company.
  await expect(visitor.getByText(/51,850\.82|12,185\.10|1,234\.57|418\.33/)).toHaveCount(0);
  await visitor.getByRole('button', { name: 'Aceptar cotización' }).click();
  await visitor.getByRole('dialog', { name: '¿Aceptar la cotización?' }).getByRole('button', { name: 'Sí, aceptar' }).click();
  await expect(visitor.getByText('Aceptaste esta cotización.')).toBeVisible();
  expect(await visitor.context().cookies()).toEqual([]);
  await visitor.context().close();

  // The project.
  await page.goto('/cotizaciones');
  await row(page, 'Casa Robles').getByRole('link').click();
  await page.waitForURL(/\/cotizaciones\/[\w-]{36}$/);
  await expectText(page, 'Aceptada');
  await seen(page, 'button', 'Crear la obra').click();
  const sheet = page.getByRole('dialog', { name: 'Crear la obra' });
  await expect(sheet.getByLabel('Nombre de la obra')).toHaveValue('Casa Robles');
  await expect(sheet.getByLabel('Ubicación')).toHaveValue('Puebla');
  await sheet.getByLabel('Inicio').fill('2026-01-05');
  await sheet.getByLabel('Días').fill('90');
  await sheet.getByRole('button', { name: 'Crear obra' }).click();
  await expect(page.getByText('Creamos la obra Casa Robles con su presupuesto.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Crear la obra' })).toHaveCount(0);
  await page.goto('/proyectos');
  await seen(page, 'link', /Casa Robles/).click();
  await page.waitForURL(/\/proyectos\/[\w-]{36}$/);
  await expectFacts(page, 'Dinero, sin IVA', { Contrato: '$64,035.92', 'Costo presupuestado': '$51,850.82', Ejercido: '$0.00', 'Utilidad estimada': '$12,185.10' });
  const project = page.url().split('/').at(-1);

  // Its advance is already an account.
  await page.goto('/finanzas/cobro');
  await seen(page, 'link', /Anticipo de Casa Robles/).click();
  await page.waitForURL(/\/cobro\/[\w-]{36}$/);
  await expectFacts(page, 'Saldo', { Total: '$24,141.54', Cobrado: '$0.00', Saldo: '$24,141.54' });

  // What stayed in the base, to the cent.
  const amounts = 'subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total';
  expect(await saved(company, `select status, decision_source, cost_cents::int as cost, ${amounts} from quotes`)).toEqual([{ status: 'accepted', decision_source: 'client_link', cost: 51_850_82, subtotal: 64_035_92, tax: 10_245_75, total: 74_281_67 }]);
  expect(await saved(company, 'select p.id, p.status, p.name, c.name as client, p.quote_id = q.id as is_same, p.contract_cents::int as contract, p.rounding_cents::int as rounding, p.tax_rate::float as tax, p.advance_rate::float as advance from projects p join clients c on c.id = p.client_id cross join quotes q'))
    .toEqual([{ id: project, status: 'active', name: 'Casa Robles', client: 'Familia Robles', is_same: true, contract: 64_035_92, rounding: 0, tax: 0.16, advance: 0.325 }]);
  expect(await saved(company, 'select c.name as category, i.name, i.quantity::float as quantity, i.unit_cost_cents::int as unit_cost, i.unit_price_cents::int as unit_price, i.total_cost_cents::int as cost, i.total_price_cents::int as price from budget_items i join budget_categories c on c.id = i.budget_category_id order by i.name')).toEqual([
    { category: 'Estructura', name: 'Cimentación', quantity: 12.35, unit_cost: 1_234_57, unit_price: 1_524_69, cost: 15_246_94, price: 18_829_92 },
    { category: 'Albañilería', name: 'Muros', quantity: 87.5, unit_cost: 418_33, unit_price: 516_64, cost: 36_603_88, price: 45_206_00 },
  ]);
  expect(await saved(company, `select source_type, status, project_id, due_date::text as due, paid_cents::int as paid, ${amounts} from receivables`)).toEqual([{ source_type: 'advance', status: 'open', project_id: project, due: '2026-01-05', paid: 0, subtotal: 20_811_67, tax: 3_329_87, total: 24_141_54 }]);
  expect(await saved(company, 'select id from transactions')).toEqual([]);
});
