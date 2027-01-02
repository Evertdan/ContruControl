import { expect, test, type Page } from '@playwright/test';
import type * as Store from '../../lib/offline/store.ts';
import { loadOffline } from './offline';
import { legible } from './legible';

declare const offline: typeof Store;

const person = { profile: { name: 'Persona de Prueba' }, organization: { name: 'Constructora de Prueba', role: 'admin' } };
async function open(page: Page) {
  await page.route('**/api/me', (route) => route.fulfill({ json: person }));
  await page.goto('/crear-empresa');
  await page.getByLabel('Nombre de la empresa').fill('Constructora de Prueba');
}

test('a person creates the company with its logo and arrives at the start', async ({ page }) => {
  await open(page);
  expect(await legible(page)).toEqual([]);
  await expect(page.locator('label').filter({ hasText: 'Subir logo' }).locator('path')).toHaveAttribute('d', /^M12 16V4/); // the arrow of the design
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>') });
  await expect(page.getByRole('img', { name: 'Logo elegido: logo.svg' })).toBeVisible();
  const [created, uploaded]: [Record<string, string>[], string[]] = [[], []];
  await page.route('**/api/organizations', (route) => { created.push(route.request().postDataJSON()); return route.fulfill({ status: 201, json: { version: 1, is_same: true } }); });
  await page.route('**/api/settings/organization/logo?*', (route) => { uploaded.push(new URL(route.request().url()).search); return route.fulfill({ json: {} }); });
  await page.getByRole('button', { name: 'Crear empresa' }).click();
  await expect(page).toHaveURL('/inicio');
  expect(created).toEqual([{ id: expect.any(String), name: 'Constructora de Prueba', rfc: '', tax_regime: '', company_type: 'Casa habitación', address: '' }]);
  expect(uploaded).toEqual([`?version=1&organization_id=${created[0]!.id}`]);
});

test('the RFC says which tax regimes can be chosen', async ({ page }) => {
  await open(page);
  const regime = page.getByLabel('Régimen fiscal (opcional)');
  const keys = () => regime.locator('option').evaluateAll((all) => all.map((one) => (one as HTMLOptionElement).value));
  expect(await keys()).toEqual(['', '601', '612', '626', '620', '621']);
  await regime.selectOption('612');
  await page.getByLabel('RFC (opcional)').fill('COT1503157H9');
  await expect.poll(keys).toEqual(['', '601', '626', '620']);
  await expect(regime).toHaveValue('');
  await regime.selectOption('601');
  expect(await legible(page)).toEqual([]);
  const sent = page.waitForRequest('**/api/organizations');
  await page.getByRole('button', { name: 'Crear empresa' }).click();
  expect((await sent).postDataJSON()).toMatchObject({ rfc: 'COT1503157H9', tax_regime: '601' });
});

test('trying again sends the same company, and says what failed', async ({ page }) => {
  await open(page);
  const ids: string[] = [];
  let status = 500;
  await page.route('**/api/organizations', (route) => {
    ids.push(route.request().postDataJSON().id);
    return status === 422 ? route.fulfill({ status, json: { error: { message: 'Revisa los datos de tu empresa.', fields: { rfc: 'Revisa el RFC: 12 o 13 letras y números.' } } } }) : route.fulfill({ status, json: {} });
  });
  const problem = page.locator('.cc-alert[role=alert]');
  const send = page.getByRole('button', { name: 'Crear empresa' });
  await send.click();
  await expect(problem).toHaveText('Algo falló de nuestro lado. Inténtalo de nuevo.');
  status = 422;
  await send.click();
  await expect(problem).toHaveText('Revisa los datos de tu empresa.');
  await expect(page.getByLabel('RFC (opcional)')).toHaveAccessibleDescription(/12 o 13 letras/);
  expect(new Set(ids).size).toBe(1);
  await page.unroute('**/api/organizations');
  await page.context().setOffline(true);
  await send.click();
  await expect(problem).toHaveText('Sin conexión. Conéctate a internet e intenta de nuevo.');
  await page.context().setOffline(false);
  await page.route('**/api/organizations', (route) => route.fulfill({ status: 201, json: { version: 1, is_same: false } }));
  await send.click();
  await expect(page.getByText('ya estaba creada con los datos de tu primer intento')).toBeVisible();
});

test('a logo that is not accepted does not lose the company', async ({ page }) => {
  await open(page);
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('no es una imagen') });
  await page.route('**/api/organizations', (route) => route.fulfill({ status: 201, json: { version: 1, is_same: true } }));
  await page.route('**/api/settings/organization/logo?*', (route) => route.fulfill({ status: 422, json: {} }));
  await page.getByRole('button', { name: 'Crear empresa' }).click();
  await expect(page.getByText('Tu empresa quedó creada, pero el logo no se subió.')).toBeVisible();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL('/inicio');
});

const company = (id: string, name: string, more = {}) => ({ id, name, role: 'admin', active_projects: 3, current: false, ...more });
/** The server has these companies, and says which one is entered. */
async function companies(page: Page, items: object[]) {
  const entered: string[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { ...person, organization: entered.length ? { name: `Empresa ${entered.at(-1)}`, role: 'admin' } : null } }));
  await page.route('**/api/organizations', (route) => route.fulfill({ json: { user_id: 'ana', name: 'Persona de Prueba', items } }));
  await page.route('**/api/organizations/*/enter', (route) => { entered.push(route.request().url().split('/').at(-2)!); return route.fulfill({ json: {} }); });
  return entered;
}

test('a person of two companies chooses one, and the other tabs leave the previous one', async ({ page, context }) => {
  const entered = await companies(page, [company('a', 'Constructora de Prueba'), company('b', 'Obras del Norte', { role: 'resident', active_projects: 1 })]);
  await page.goto('/inicio');
  await expect(page).toHaveURL('/empresas');
  await expect(page.getByText('Entraste como Persona de Prueba.')).toBeVisible();
  const second = page.getByRole('button', { name: 'Obras del Norte Residente · 1 obra activa' });
  await expect(second).toBeVisible();
  expect(await legible(page)).toEqual([]);

  const other = await context.newPage();
  let loads = 0;
  await other.route('**/api/me', (route) => { loads++; return route.fulfill({ json: person }); });
  await other.goto('/inicio');
  await expect(other.getByText('Constructora de Prueba', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await second.click();
  await expect(page.getByText('Empresa b', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  expect(entered).toEqual(['b']);
  await expect.poll(() => loads).toBe(2);
});

test('with one company there is nothing to choose, and without any the person creates it', async ({ page }) => {
  await companies(page, [company('a', 'Constructora de Prueba')]);
  await page.goto('/empresas');
  await expect(page.getByText('Empresa a', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await companies(page, []);
  await page.goto('/empresas');
  await page.getByRole('link', { name: 'Crear mi empresa' }).click();
  await expect(page).toHaveURL('/crear-empresa');
  await page.goto('/empresas');
  await page.route('**/api/auth/sign-out', (route) => route.fulfill({ json: { next: 'sign-in' } }));
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL('/entrar');
});

test('what the phone kept of a company goes when its access ended with the app closed', async ({ page }) => {
  await companies(page, [company('a', 'Constructora de Prueba', { current: true }), company('b', 'Obras del Norte')]);
  await page.goto('/entrar');
  await loadOffline(page);
  await page.evaluate(async () => {
    for (const [userId, organizationId] of [['ana', 'a'], ['ana', 'ended'], ['beto', 'ended']] as const) (await offline.LocalStore.open({ userId, organizationId })).close();
  });
  const kept = () => page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name).sort());
  // Without an answer nothing is known, so nothing is erased.
  await page.route('**/api/organizations', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await page.goto('/empresas');
  await expect(page.getByText(/No pudimos cargar tus empresas/)).toBeVisible();
  expect(await kept()).toEqual(['cc_ana_a', 'cc_ana_ended', 'cc_beto_ended']);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('button', { name: /Obras del Norte/ })).toBeVisible();
  expect(await kept()).toEqual(['cc_ana_a', 'cc_beto_ended']);
});

test('it says when a company cannot be opened, and the open one is only shown again', async ({ page }) => {
  await companies(page, [company('a', 'Constructora de Prueba', { current: true }), company('b', 'Obras del Norte')]);
  await page.route('**/api/organizations/*/enter', (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto('/empresas');
  await page.getByRole('button', { name: /Obras del Norte/ }).click();
  await expect(page.locator('.cc-alert[role=alert]')).toHaveText('Ya no tienes acceso a esta empresa.');
  await page.route('**/api/organizations', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await page.reload();
  await expect(page.locator('.cc-alert[role=alert]')).toHaveText(/No pudimos cargar tus empresas/);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await page.route('**/api/me', (route) => route.fulfill({ json: person }));
  await page.getByRole('button', { name: /Abierta/ }).click();
  await expect(page.getByText('Constructora de Prueba', { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test('a phone reads the whole name of the tax regime', async ({ page, isMobile }) => {
  await open(page);
  if (isMobile) await page.setViewportSize({ width: 360, height: 800 });
  const regime = page.getByLabel('Régimen fiscal (opcional)');
  await regime.selectOption('612');
  const whole = page.locator('.cc-field p').getByText('Personas Físicas con Actividades Empresariales y Profesionales');
  await expect(whole).toBeVisible({ visible: isMobile }); // a desktop has room for it in the field
  await expect(regime).toHaveAccessibleDescription(/Está en tu Constancia de Situación Fiscal\.$/);
  expect(await legible(page)).toEqual([]);
  // A regime that this RFC cannot have is no longer chosen nor named.
  await page.getByLabel('RFC (opcional)').fill('COT1503157H9');
  await expect(regime).toHaveValue('');
  await expect(whole).toHaveCount(0);
});
