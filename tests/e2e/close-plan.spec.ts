import { expect, type Page, test } from '@playwright/test';
import { legible } from './legible';
import { active, cancelled, ended, enter, older, owed, type Subscription, trial } from './plan';

const later = '2030-02-01T18:00:00Z';
const still = /todo sigue funcionando/i;
/** The erasing is off, as today. */
const closing = { closes_at: null as string | null, erases_at: null as string | null, can_cancel: true, must_ask_again: false, is_erasing: false, has_started: false };
async function visit(page: Page, plan: Subscription, path = '/ajustes/cuenta/cerrar', state = closing) {
  await page.route('**/api/account/close', (route) => route.fulfill({ json: state }));
  await page.route('**/api/account/export', (route) => route.fulfill({ json: { copy: null, left_today: 3 } }));
  return enter(page, plan, { path });
}
const asked = { ...closing, closes_at: later };

test('with a plan, closing says that it is cancelled and until when it lasts', async ({ page }) => {
  await visit(page, active);
  await expect(page.getByText('Tu plan Constructora se cancela: ya no habrá más cobros. Puedes capturar hasta el 19 ene 2030; después, solo consultar y descargar.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(still);
  expect(await legible(page)).toEqual([]);
  await visit(page, owed);
  await expect(page.getByText(/tiene un cobro pendiente y termina al pedir el cierre/)).toBeVisible();
  await visit(page, ended);
  await expect(page.getByText('Tu empresa está en solo lectura: puedes consultar y descargar, pero no capturar.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(still);
});

test('without a plan everything keeps working, and it says so', async ({ page }) => {
  await visit(page, trial);
  await expect(page.getByText('La cuenta queda en proceso de cierre y todo sigue funcionando.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/tu plan/i);
});

test('in the trial it says when it ends, if that comes before the closing', async ({ page }) => {
  const now = '2030-01-07T18:00:00Z';
  const said = 'Tu prueba termina el 19 ene 2030. Hasta entonces todo sigue funcionando; después puedes consultar y descargar, pero no capturar.';
  await page.clock.setFixedTime(new Date(now));
  await visit(page, trial);
  await expect(page.getByText(said)).toBeVisible();
  await expect(page.getByText('La cuenta queda en proceso de cierre.', { exact: true })).toBeVisible();
  for (const path of ['/ajustes/cuenta/cerrar', '/ajustes/cuenta']) {
    await visit(page, { ...trial, closes_at: later }, path, asked);
    await expect(page.getByText(said)).toBeVisible();
    // It is erased before the trial ends.
    await visit(page, { ...trial, closes_at: '2030-01-18T18:00:00Z' }, path, { ...asked, closes_at: '2030-01-18T18:00:00Z' });
    await expect(page.getByText(/Mientras tanto todo sigue funcionando\./)).toBeVisible();
  }
  await visit(page, trial, '/ajustes/cuenta', asked);
  await page.route('**/api/account/close/cancel', (route) => route.fulfill({ json: closing }));
  await page.getByRole('button', { name: 'Cancelar el cierre' }).click();
  await expect(page.getByText('Cancelaste el cierre. La cuenta y sus datos siguen igual.')).toBeVisible();
});

test('a plan that ended without being paid lasts until its days of grace, and no date is of the past', async ({ page }) => {
  for (const path of ['/ajustes/cuenta/cerrar', '/ajustes/cuenta']) {
    const isAsked = path === '/ajustes/cuenta';
    await visit(page, { ...owed, is_hired: false, hired_price: null, closes_at: isAsked ? later : null }, path, isAsked ? asked : closing);
    await expect(page.getByText('Tu plan Constructora terminó por falta de pago: ya no habrá más cobros. Puedes capturar hasta el 12 ene 2030; después, solo consultar y descargar.')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('29 dic 2026');
  }
  // It was renewed and its notice did not arrive yet.
  await visit(page, { ...active, current_period_ends_at: '2026-12-29T18:00:00Z', next_charge_at: '2026-12-29T18:00:00Z' });
  await expect(page.getByText('Tu plan Constructora se cancela: ya no habrá más cobros. Puedes capturar hasta el fin de lo pagado; después, solo consultar y descargar.')).toBeVisible();
  await visit(page, { ...active, closes_at: later, next_charge_at: '2026-12-29T18:00:00Z' }, '/ajustes/cuenta', asked);
  await expect(page.getByText(/sigue activo\. Lo intentamos cada hora/)).toBeVisible();
});

test('the charge that could not be stopped is of the price that was hired', async ({ page }) => {
  await visit(page, { ...older, closes_at: later }, '/ajustes/cuenta', asked);
  await expect(page.getByText(/se cobra el 19 ene 2030: \$1,160\.00, IVA incluido\./)).toBeVisible();
});

test('while it closes, it says how the plan is', async ({ page }) => {
  for (const path of ['/ajustes/cuenta/cerrar', '/ajustes/cuenta']) {
    await visit(page, { ...cancelled, closes_at: later }, path, asked);
    await expect(page.getByText(/Tu plan Constructora está cancelado: ya no habrá más cobros\. Puedes capturar hasta el 19 ene 2030/)).toBeVisible();
    await expect(page.locator('main')).not.toContainText(still);
    // The provider did not answer yet.
    await visit(page, { ...active, closes_at: later }, path, asked);
    await expect(page.getByText(/Todavía no pudimos cancelar tu plan: sigue activo y se cobra el 19 ene 2030: \$1,390\.84, IVA incluido\./)).toBeVisible();
  }
});

test('after taking the closing back, it says how the plan stayed', async ({ page }) => {
  for (const [plan, said] of [
    [cancelled, 'Cancelaste el cierre y conservas tus datos. Tu plan Constructora sigue cancelado. Puedes capturar hasta el 19 ene 2030; después, solo consultar y descargar. Si quieres seguir, consérvalo en Plan y pago.'],
    [active, 'Cancelaste el cierre y conservas tus datos. Tu plan Constructora sigue activo y se cobra el 19 ene 2030: $1,390.84, IVA incluido.'],
    [trial, 'Cancelaste el cierre. La cuenta y sus datos siguen igual.'],
  ] as const) {
    await visit(page, plan, '/ajustes/cuenta', asked);
    await page.route('**/api/account/close/cancel', (route) => route.fulfill({ json: closing }));
    await page.getByRole('button', { name: 'Cancelar el cierre' }).click();
    await expect(page.getByText(said)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver mi plan' })).toHaveCount(plan === trial ? 0 : 1);
  }
  expect(await legible(page)).toEqual([]);
});

test('if the plan does not load, it promises nothing about it', async ({ page }) => {
  await visit(page, active);
  await page.route('**/api/settings/subscription', (route) => route.abort());
  await page.reload();
  await expect(page.getByText('Si tienes un plan contratado, se cancela: ya no habrá más cobros y dura hasta el fin de lo pagado.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(still);
});
