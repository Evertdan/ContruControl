import { expect, type Page, test } from '@playwright/test';
import { addProject, openCompany, saved, seen } from './company';

const concepts = [{ name: 'Cimentación', unit: 'lote', quantity: '1', unit_price_cents: 33_333_35 }, { name: 'Muros', unit: 'm2', quantity: '120.5', unit_price_cents: 415_75 }];

async function addConcept(page: Page, name: string, percent: string, amount: string) {
  await seen(page, 'button', 'Agregar concepto').click();
  const sheet = page.getByRole('dialog', { name: 'Agregar concepto' });
  await sheet.getByLabel('Concepto').selectOption(name);
  await sheet.getByLabel('Avance a cobrar %').fill(percent);
  await expect(sheet.getByText(amount)).toBeVisible();
  await sheet.getByRole('button', { name: 'Agregar', exact: true }).click();
}

async function sign(page: Page, label: string) {
  const pad = page.getByRole('img', { name: label });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 60, { steps: 4 });
  await page.mouse.up();
}

/** The balance of the account that is open. */
async function expectBalance(page: Page, state: string, amounts: Record<string, string>) {
  const card = page.getByRole('region', { name: 'Saldo' });
  await expect(card.getByText(state, { exact: true })).toBeVisible();
  for (const [name, amount] of Object.entries(amounts)) await expect(card.locator('dl > div').filter({ has: page.getByText(name, { exact: true }) })).toContainText(amount);
}

test('advance, estimate, signatures, approval, a partial payment and the last one', async ({ page }) => {
  const company = await openCompany(page, 'Roberto López', 'Constructora Recorrido');
  const project = await addProject(page, 'Familia Robles', { name: 'Casa Robles', contract_cents: 83_431_23, advance_rate: '0.3' }, concepts);

  // The advance: 30% of the contract, with VAT.
  await page.goto('/finanzas/cobro');
  await seen(page, 'link', /Anticipo de Casa Robles/).click();
  await page.waitForURL(/\/cobro\/[\w-]{36}$/);
  await expectBalance(page, 'Vencida', { Total: '$29,034.07', Cobrado: '$0.00', Saldo: '$29,034.07' });
  await seen(page, 'link', 'Registrar cobro').click();
  await page.waitForURL('**/registrar');
  await expect(page.getByLabel('¿Cuánto recibiste?')).toHaveValue('29034.07');
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('«Anticipo de Casa Robles» quedó pagada por $29,034.07.')).toBeVisible();

  // The estimate: all of one concept and 40% of the other.
  await page.goto('/estimaciones');
  await seen(page, 'link', 'Nueva estimación').click();
  await page.waitForURL('**/estimaciones/nueva');
  await addConcept(page, 'Cimentación', '100', '$33,333.35');
  await addConcept(page, 'Muros', '40', '$20,039.15');
  const preview = page.getByRole('region', { name: 'A cobrar' });
  for (const amount of ['$53,372.50', '−$16,011.75', '$5,977.72', '$43,338.47']) await expect(preview.getByText(amount, { exact: true })).toBeVisible();
  await seen(page, 'button', 'Guardar borrador').click();
  await page.waitForURL(/\/estimaciones\/[\w-]{36}$/);
  const estimate = page.url();
  const amounts = page.getByRole('region', { name: 'Importes' });
  for (const amount of ['$53,372.50', '−$16,011.75', '$5,977.72', '$43,338.47']) await expect(amounts.getByText(amount, { exact: true })).toBeVisible();

  // Both parties sign on this screen.
  await page.getByRole('button', { name: 'Enviar a firma' }).click();
  await page.getByRole('dialog', { name: '¿Enviar a firma?' }).getByRole('button', { name: 'Enviar' }).click();
  await seen(page, 'link', 'Firmar').click();
  await page.waitForURL('**/firmar');
  await expect(page.getByRole('region', { name: 'Cliente' }).getByLabel('Nombre de quien firma')).toHaveValue('Familia Robles');
  await sign(page, 'Firma: cliente');
  await sign(page, 'Firma: contratista');
  await page.getByRole('button', { name: 'Guardar firmas' }).click();
  await page.waitForURL(estimate);
  await expect(page.getByText('Firmada por ambas partes')).toBeVisible();
  for (const [party, name] of [['cliente', 'Familia Robles'], ['contratista', 'Roberto López']]) {
    await page.getByRole('button', { name: `Ver firma de ${name}` }).click();
    const sheet = page.getByRole('dialog', { name: `Firma del ${party}` });
    await expect.poll(() => sheet.getByRole('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await sheet.getByRole('button', { name: 'Cerrar' }).click();
  }

  // The approval opens the account.
  await page.getByRole('button', { name: 'Aprobada' }).click();
  await page.getByRole('dialog', { name: '¿El cliente la aprobó?' }).getByRole('button', { name: 'Sí, la aprobó' }).click();
  await expect(page.getByText(/se creó la cuenta por cobrar/)).toBeVisible();
  const folio = (await page.getByRole('heading', { level: 1 }).filter({ visible: true }).first().innerText()).trim();
  expect(folio).toMatch(/^EST-\d{4}-001$/);

  // A part first.
  await seen(page, 'link', /^(Cobrar|Registrar cobro)$/).click();
  await page.waitForURL('**/registrar');
  const account = page.url().replace('/registrar', '');
  await page.getByLabel('¿Cuánto recibiste?').fill('20,000.00');
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText('Recibiste $20,000.00. Quedan $23,338.47 por cobrar.')).toBeVisible();
  await page.goto(estimate);
  await expect(page.getByText('Por cobrar', { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // Then the rest, which is what the screen proposes.
  await page.goto(account);
  await expectBalance(page, 'Próxima', { Total: '$43,338.47', Cobrado: '$20,000.00', Saldo: '$23,338.47' });
  await seen(page, 'link', 'Registrar cobro').click();
  await page.waitForURL('**/registrar');
  await expect(page.getByLabel('¿Cuánto recibiste?')).toHaveValue('23338.47');
  await page.getByRole('button', { name: 'Registrar cobro' }).click();
  await expect(page.getByText(`«Estimación ${folio} de Casa Robles» quedó pagada por $43,338.47.`)).toBeVisible();
  await page.goto(account);
  await expectBalance(page, 'Pagada', { Total: '$43,338.47', Cobrado: '$43,338.47', Saldo: '$0.00' });
  await expect(page.getByRole('link', { name: 'Registrar cobro' })).toHaveCount(0);
  await page.goto(estimate);
  await expect(page.getByText('Pagada', { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // What stayed in the base, to the cent.
  expect(await saved(company, 'select status, folio, project_id, subtotal_cents::int as subtotal, amortization_cents::int as amortization, tax_cents::int as tax, total_cents::int as total from estimates'))
    .toEqual([{ status: 'paid', folio, project_id: project, subtotal: 53_372_50, amortization: 16_011_75, tax: 5_977_72, total: 43_338_47 }]);
  expect(await saved(company, 'select s.party, s.signer_name, s.content_hash = e.content_hash as is_same, f.status from estimate_signatures s join estimates e on e.id = s.estimate_id join files f on f.id = s.signature_file_id where s.voided_at is null order by s.party'))
    .toEqual([{ party: 'client', signer_name: 'Familia Robles', is_same: true, status: 'ready' }, { party: 'contractor', signer_name: 'Roberto López', is_same: true, status: 'ready' }]);
  expect(await saved(company, 'select source_type, status, subtotal_cents::int as subtotal, tax_cents::int as tax, total_cents::int as total, paid_cents::int as paid from receivables order by source_type'))
    .toEqual([{ source_type: 'advance', status: 'paid', subtotal: 25_029_37, tax: 4_004_70, total: 29_034_07, paid: 29_034_07 }, { source_type: 'estimate', status: 'paid', subtotal: 37_360_75, tax: 5_977_72, total: 43_338_47, paid: 43_338_47 }]);
  // One income for each payment, and nothing else.
  expect(await saved(company, 'select t.type, t.category, t.status, t.subtotal_cents::int as subtotal, t.tax_cents::int as tax, t.total_cents::int as total, t.total_cents = p.amount_cents as is_same from transactions t left join receivable_payments p on p.id = t.source_id order by t.folio')).toEqual([
    { type: 'income', category: 'advance', status: 'approved', subtotal: 25_029_37, tax: 4_004_70, total: 29_034_07, is_same: true },
    { type: 'income', category: 'estimate', status: 'approved', subtotal: 17_241_38, tax: 2_758_62, total: 20_000_00, is_same: true },
    { type: 'income', category: 'estimate', status: 'approved', subtotal: 20_119_37, tax: 3_219_10, total: 23_338_47, is_same: true },
  ]);
  expect(await saved(company, 'select count(*)::int as payments from receivable_payments where cancelled_at is null')).toEqual([{ payments: 3 }]);
});
