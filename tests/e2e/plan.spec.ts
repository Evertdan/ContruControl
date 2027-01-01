import { expect, test } from '@playwright/test';
import { legible } from './legible';
import { active, cancelled, ended, enter, older, owed, paid, stopped, trial } from './plan';

test('a trial says what is left, what is used and the three plans', async ({ page }) => {
  await enter(page, trial);
  await expect(page.getByText('Te quedan 18 días de prueba. No se cobra nada hasta que elijas un plan.')).toBeVisible();
  await expect(page.getByText('3 de 10')).toBeVisible();
  await expect(page.getByText('4 de 15')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Constructora' }).filter({ hasText: '$1,199 al mes + IVA' })).toContainText('Tu prueba');
  await expect(page.getByText('$2,999 al mes + IVA')).toBeVisible();
  await expect(page.getByText('Aún no hay pagos. Aquí verás cada cobro confirmado.')).toBeVisible();
  expect(await legible(page)).toEqual([]);
});

test('without the keys of the provider nothing is offered, and it says so', async ({ page }) => {
  for (const state of [trial, { ...active, can_pay: false }, { ...owed, can_pay: false }, { ...cancelled, can_pay: false }]) {
    await enter(page, state);
    await expect(page.getByText('Todavía no se puede contratar desde la app.')).toBeVisible();
    await expect(page.locator('main').getByRole('button')).toHaveCount(0);
    await expect(page.locator('main').getByRole('link', { name: /Elegir/ })).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('provisionales');
  }
});

test('a hired plan says when it charges, how much with VAT and what was paid', async ({ page }) => {
  await enter(page, active, { payments: paid });
  const plan = page.getByRole('region', { name: 'Plan Constructora' });
  await expect(plan).toContainText('Activo');
  await expect(plan).toContainText('19 ene 2030');
  await expect(plan).toContainText('$1,390.84, IVA incluido');
  const row = page.getByRole('row').filter({ hasText: '19 dic 2026' });
  for (const part of ['$1,199.00', '$191.84', '$1,390.84', 'Pagado']) await expect(row).toContainText(part);
  expect(await legible(page)).toEqual([]);
});

test('the next charge is what was hired, not what the plan costs today', async ({ page }) => {
  await enter(page, older);
  const plan = page.getByRole('region', { name: 'Plan Constructora' });
  await expect(plan).toContainText('$1,160.00, IVA incluido');
  await expect(plan).not.toContainText('$1,390.84');
  // Without knowing it, only the day is said.
  await enter(page, { ...active, hired_price: null });
  await expect(plan).toContainText('19 ene 2030');
  await expect(plan).not.toContainText('$');
});

test('each other state says what happens and until when', async ({ page }) => {
  await enter(page, owed);
  await expect(page.getByText('No pudimos cobrar tu plan. Tienes hasta el 12 ene 2030 para ponerte al corriente; después, tu empresa queda en solo lectura.')).toBeVisible();
  await expect(page.getByText('Próximo cobro')).toHaveCount(0);
  await enter(page, stopped);
  await expect(page.getByText(/solo lectura desde el 5 ene 2027.*Hay un cobro pendiente de tu plan\./)).toBeVisible();
  await enter(page, ended);
  await expect(page.getByText(/solo lectura desde el 20 dic 2026/)).toBeVisible();
  await expect(page.getByText('Hay un cobro pendiente')).toHaveCount(0);
  await enter(page, cancelled);
  await expect(page.getByText('Tu plan está cancelado: ya no habrá más cobros. Sigue activo hasta el 19 ene 2030; después puedes consultar y descargar, pero no capturar.')).toBeVisible();
  await enter(page, { ...cancelled, is_hired: false, read_only_since: '2026-12-20T18:00:00Z', current_period_ends_at: '2026-12-20T18:00:00Z' });
  await expect(page.getByText(/Tu plan terminó\. Tu empresa está en solo lectura desde el 20 dic 2026/)).toBeVisible();
});

test('a manager sees the plan, but neither its payments nor what changes it; a resident does not enter', async ({ page }) => {
  await enter(page, { ...trial, can_pay: true }, { role: 'manager' });
  await expect(page.getByText('3 de 10')).toBeVisible();
  await expect(page.getByText('Solo un Admin puede contratar un plan.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pagos' })).toHaveCount(0);
  await expect(page.locator('main').getByRole('button')).toHaveCount(0);
  await enter(page, trial, { role: 'resident' });
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
});

test('what does not load can be tried again, the payments apart from the plan', async ({ page }) => {
  await enter(page, active, { payments: paid });
  await page.route('**/api/settings/subscription/payments', (route) => route.fulfill({ status: 500, json: {} }));
  await page.reload();
  await expect(page.getByText('No pudimos cargar tus pagos')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Plan Constructora' })).toBeVisible();
  await page.route('**/api/settings/subscription', (route) => route.abort());
  await page.reload();
  await expect(page.getByText('No pudimos cargar tu plan')).toBeVisible();
  await expect(page.getByText('Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await page.route('**/api/settings/subscription', (route) => route.fulfill({ json: active }));
  await page.getByRole('button', { name: 'Reintentar' }).first().click();
  await expect(page.getByRole('region', { name: 'Plan Constructora' })).toBeVisible();
});

test('an Admin sees here too that the charge waits for an email that leaves, and nobody else does', async ({ page }) => {
  const waiting = { ...active, postponed_charge: { day: '2030-02-03', total_cents: null } };
  const server = await enter(page, waiting);
  const notice = page.getByText('No pudimos entregar el correo que avisa del cobro de tu plan, así que lo pospusimos. La nueva fecha es el 3 feb 2030. Todavía no podemos confirmar el total.');
  await expect(notice).toBeVisible();
  await expect(page.getByRole('link', { name: 'Revisar mi correo' })).toHaveAttribute('href', '/ajustes/perfil');
  expect(await legible(page)).toEqual([]);
  server.now = active;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Lo que usas' })).toBeVisible();
  await expect(notice).toHaveCount(0);
  await page.unrouteAll();
  await enter(page, waiting, { role: 'manager' });
  await expect(page.getByRole('heading', { name: 'Lo que usas' })).toBeVisible();
  await expect(notice).toHaveCount(0);
});
