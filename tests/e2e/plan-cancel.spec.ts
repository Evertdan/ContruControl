import { expect, test } from '@playwright/test';
import { givesFocusBack, legible } from './legible';
import { active, cancel, cancelled, enter, older, owed, refusal, stopped } from './plan';

test('cancelling says until when, is asked once and can be taken back', async ({ page }) => {
  await enter(page, active);
  const methods: string[] = [];
  await page.route(cancel, async (route) => { methods.push(route.request().method()); await new Promise((done) => setTimeout(done, 300)); await route.fulfill({ json: route.request().method() === 'POST' ? cancelled : active }); });
  const opener = page.getByRole('button', { name: 'Cancelar plan' });
  await givesFocusBack(page, opener);
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Cancelar plan' });
  await expect(dialog).toContainText('Ya no habrá más cobros. Conservas el acceso hasta el 19 ene 2030. Después puedes consultar y descargar, pero no capturar.');
  expect(await legible(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Volver' }).click();
  expect(methods).toEqual([]);
  await opener.click();
  await dialog.getByRole('button', { name: 'Cancelar plan' }).dblclick();
  await expect(page.getByText(/Tu plan está cancelado: ya no habrá más cobros\. Sigue activo hasta el 19 ene 2030/)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toHaveCount(0);
  expect(methods).toEqual(['POST']);
  expect(await legible(page)).toEqual([]);

  await page.getByRole('button', { name: 'Conservar mi plan' }).click();
  const keep = page.getByRole('dialog', { name: 'Conservar mi plan' });
  for (const part of ['19 ene 2030', 'Constructora', '$1,390.84', 'Después se cobra lo mismo cada mes.']) await expect(keep).toContainText(part);
  await keep.getByRole('button', { name: 'Conservar mi plan' }).click();
  await expect(keep.getByText('Para conservar tu plan, autoriza el cobro.')).toBeVisible();
  expect(methods).toEqual(['POST']);
  expect(await legible(page)).toEqual([]);
  await keep.getByLabel(cancelled.keep!.consent_text).check();
  await keep.getByRole('button', { name: 'Conservar mi plan' }).click();
  await expect(page.getByText('Tu plan sigue activo.')).toBeVisible();
  expect(methods).toEqual(['POST', 'DELETE']);
});

test('with a debt it says that the plan ends at once', async ({ page }) => {
  for (const state of [owed, stopped]) {
    await enter(page, state);
    await page.getByRole('button', { name: 'Cancelar plan' }).click();
    await expect(page.getByRole('dialog')).toContainText('Como hay un cobro pendiente, tu plan termina en este momento y no se intenta cobrar otra vez.');
    await expect(page.getByRole('dialog')).not.toContainText('hasta el');
  }
});

test('it sends what it says that will happen, and a debt that it did not know is read before deciding again', async ({ page }) => {
  const server = await enter(page, active);
  const sent: unknown[] = [];
  let answer: object = refusal(409, 'INVALID_TRANSITION', 'Hay un cobro pendiente: si cancelas, tu plan terminaría en este momento. Revísalo antes de continuar.');
  await page.route(cancel, (route) => { sent.push(route.request().postDataJSON()); return route.fulfill(answer); });
  const [opener, dialog] = [page.getByRole('button', { name: 'Cancelar plan' }), page.getByRole('dialog')];
  await opener.click();
  await dialog.getByRole('button', { name: 'Cancelar plan' }).click();
  await expect(dialog).toContainText('tu plan terminaría en este momento');
  await expect(page.getByText(/Tu plan está cancelado/)).toHaveCount(0);
  server.now = owed;
  await dialog.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByText(/No pudimos cobrar tu plan/)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  answer = { json: { ...cancelled, is_hired: false, hired_price: null, read_only_since: '2026-12-29T18:00:00Z', current_period_ends_at: '2026-12-29T18:00:00Z' } };
  await page.getByRole('button', { name: 'Cancelar plan' }).first().click();
  await expect(dialog).toContainText('tu plan termina en este momento');
  await dialog.getByRole('button', { name: 'Cancelar plan' }).click();
  await expect(page.getByText(/Tu plan terminó\./)).toBeVisible();
  expect(sent).toEqual([{ ends: 'period_end' }, { ends: 'now' }]);
});

test('keeping it sends the day and the total that were shown, and if they changed they are accepted again', async ({ page }) => {
  const kept = { ...cancelled.keep!, subtotal_cents: 1_000_00, tax_cents: 160_00, total_cents: 1_160_00 };
  const server = await enter(page, { ...older, status: 'cancelled', next_charge_at: null, keep: kept });
  const sent: unknown[] = [];
  await page.route(cancel, (route) => { sent.push(route.request().postDataJSON()); return route.fulfill(refusal(422, 'VALIDATION_FAILED', 'Revisa los datos de tu plan.', { next_charge_at: 'La fecha del siguiente cobro cambió. Revísala antes de continuar.' })); });
  const [opener, dialog] = [page.getByRole('button', { name: 'Conservar mi plan' }), page.getByRole('dialog')];
  await opener.click();
  await expect(dialog).toContainText('$1,160.00');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Conservar mi plan' }).click();
  await expect(dialog).toContainText('La fecha del siguiente cobro cambió');
  expect(sent).toEqual([{ id: expect.any(String), total_cents: 1_160_00, next_charge_at: kept.next_charge_at, accepts_charges: true }]);
  server.now = { ...server.now, keep: { ...kept, next_charge_at: '2030-01-21T18:00:00Z', consent_text: 'Autorizo otra fecha.' } };
  await dialog.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(dialog).toHaveCount(0);
  await opener.click();
  await expect(dialog).toContainText('21 ene 2030');
  await expect(dialog.getByLabel('Autorizo otra fecha.')).not.toBeChecked();
});

test('a refusal and a lost connection say that nothing changed yet', async ({ page }) => {
  const server = await enter(page, cancelled);
  await page.route(cancel, (route) => route.abort());
  const opener = page.getByRole('button', { name: 'Conservar mi plan' });
  await opener.click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Conservar mi plan' });
  await dialog.getByRole('checkbox').check();
  await page.context().setOffline(true);
  await confirm.click();
  await expect(dialog.getByText('Sin conexión. Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await page.context().setOffline(false);
  await page.route(cancel, (route) => route.fulfill(refusal(409, 'INVALID_TRANSITION', 'Tu plan ya terminó. Puedes contratarlo de nuevo.')));
  await confirm.click();
  await expect(dialog.getByText('Tu plan ya terminó. Puedes contratarlo de nuevo.')).toBeVisible();
  server.now = { ...cancelled, is_hired: false, read_only_since: '2026-12-20T18:00:00Z', first_charge_at: null, keep: null };
  await dialog.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByText(/Tu plan terminó\. Tu empresa está en solo lectura/)).toBeVisible();
  await expect(opener).toHaveCount(0);
});

test('only the cancelling is left while the account closes, and nothing for a manager', async ({ page }) => {
  const closes_at = '2030-02-01T18:00:00Z';
  await enter(page, { ...active, closes_at });
  await expect(page.getByRole('button', { name: 'Cancelar plan' })).toBeVisible();
  await enter(page, { ...cancelled, closes_at, keep: null });
  await expect(page.getByText(/Tu plan está cancelado/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Conservar mi plan' })).toHaveCount(0);
  await enter(page, active, { role: 'manager' });
  await expect(page.getByRole('region', { name: 'Plan Constructora' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar plan' })).toHaveCount(0);
});
