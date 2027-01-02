import { expect, type Page, test } from '@playwright/test';
import { legible } from './legible';
import { active, checkout, ended, enter, open, owed, refusal, trial } from './plan';

const pay = 'https://checkout.example.test/cs_1';
const consent = open.plans[1]!.consent_text;
/** The page of the provider, which is not ours. */
const provider = (page: Page) => page.route('https://checkout.example.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Pagar</h1>' }));
/** A phone goes to another page; a desktop opens it over the plans. */
const choose = (page: Page, isMobile: boolean, name = 'Constructora') => page.getByRole(isMobile ? 'link' : 'button', { name: `Elegir ${name}` }).click();
const go = (page: Page) => page.getByRole('button', { name: 'Continuar al pago' }).filter({ visible: true });

test('hiring says how much, since when and what is accepted, and goes once to the provider', async ({ page, isMobile }) => {
  await enter(page, open);
  await provider(page);
  const sent: Record<string, unknown>[] = [];
  await page.route(checkout, async (route) => { sent.push(route.request().postDataJSON()); await new Promise((done) => setTimeout(done, 500)); await route.fulfill({ json: { url: pay } }); });
  await choose(page, isMobile);
  await expect(page.getByRole('heading', { name: 'Contratar Constructora' }).filter({ visible: true })).toBeVisible();
  for (const part of ['$1,199.00', '$191.84', '$1,390.84', 'Hoy no se cobra nada. El primer cobro se hace el 19 ene 2030. Puedes cancelar antes.', consent]) await expect(page.getByText(part, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/no ContruControl/)).toBeVisible();
  expect(await legible(page)).toEqual([]);

  await go(page).click();
  await expect(page.getByText('Para contratar, autoriza el cobro de cada mes.')).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByLabel(consent).check();
  await go(page).dblclick();
  await expect(page).toHaveURL(pay);
  expect(sent).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), plan: 'builder', total_cents: 1_390_84, first_charge_at: open.first_charge_at, accepts_charges: true }]);

  // Giving up: the provider sends back to the plan, and nothing says that it was paid.
  await page.goto('/ajustes/plan');
  await expect(page.getByText(/Saliste de la página de pago y todavía no hay una confirmación/)).toBeVisible();
  await page.reload();
  await expect(page.getByText('3 de 10')).toBeVisible();
  await expect(page.getByText(/Saliste de la página de pago/)).toHaveCount(0);
});

test('after the trial it is charged at once, and a smaller plan says what does not fit', async ({ page, isMobile }) => {
  await enter(page, ended);
  await choose(page, isMobile, 'Independiente');
  await expect(page.getByText('El primer cobro se hace hoy, al terminar el pago.')).toBeVisible();
  await expect(page.getByText('Este plan incluye 2 personas y tienes 3. Lo que ya tienes sigue igual, pero no podrás agregar más.')).toBeVisible();
});

test('a lost answer is sent again the same; a refused one, as another and after reading what changed', async ({ page, isMobile }) => {
  const server = await enter(page, open);
  await provider(page);
  await choose(page, isMobile);
  await page.getByLabel(consent).check();
  const ids: string[] = [];
  let answer: Parameters<Parameters<Parameters<Page['route']>[1]>[0]['fulfill']>[0] | undefined;
  await page.route(checkout, (route) => { ids.push(route.request().postDataJSON().id); return answer ? route.fulfill(answer) : route.abort(); });
  await go(page).click();
  await expect(page.getByText('Algo falló de nuestro lado. Inténtalo de nuevo.')).toBeVisible();
  await page.context().setOffline(true);
  await go(page).click();
  await expect(page.getByText('Sin conexión. Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await expect(page.getByLabel(consent)).toBeChecked();
  await page.context().setOffline(false);

  answer = refusal(422, 'VALIDATION_FAILED', 'Revisa los datos de tu plan.', { total_cents: 'El precio cambió. Revísalo antes de continuar.' });
  await go(page).click();
  await expect(page.getByText('Revisa los datos de tu plan. El precio cambió. Revísalo antes de continuar.')).toBeVisible();
  const other = consent.replace('$1,390.84', '$1,400.00');
  server.now = { ...open, plans: open.plans.map((one) => (one.id === 'builder' ? { ...one, total_cents: 1_400_00, consent_text: other } : one)) };
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByLabel(other)).not.toBeChecked();
  await page.getByLabel(other).check();

  answer = refusal(409, 'IDEMPOTENCY_CONFLICT', 'Esta solicitud ya se usó. Vuelve a elegir tu plan.');
  await go(page).click();
  await expect(page.getByText('Esta solicitud ya se usó. Vuelve a elegir tu plan.')).toBeVisible();
  answer = { json: { url: pay } };
  await go(page).click();
  await expect(page).toHaveURL(pay);
  expect(ids.at(-3)).toBe(ids[0]); // the lost ones and the first that was answered
  expect(new Set(ids).size).toBe(3);
});

test('what cannot be hired is not offered, not even by its address', async ({ page }) => {
  for (const [state, why] of [[trial, 'Todavía no se puede contratar desde la app.'], [active, /Todavía no se puede cambiar de plan/], [{ ...open, closes_at: '2030-02-01T18:00:00Z' }, /primero cancela el cierre/]] as const) {
    await enter(page, state);
    await expect(page.getByText(why)).toBeVisible();
    await expect(page.getByText(/^Elegir /)).toHaveCount(0);
    await page.goto('/ajustes/plan/contratar?plan=builder');
    await expect(page.getByText('No se puede contratar este plan')).toBeVisible();
    await expect(page.getByText(why)).toBeVisible();
    await expect(page.getByText('Continuar al pago')).toHaveCount(0);
  }
  await enter(page, open, { role: 'manager', path: '/ajustes/plan/contratar?plan=builder' });
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
});

test('coming back waits for the server, and only then says that there is a plan', async ({ page }) => {
  const server = await enter(page, open, { path: '/ajustes/plan?pago=listo' });
  await expect(page.getByRole('heading', { name: 'Estamos esperando la confirmación' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/Ya tienes|pagad|cobramos/);
  expect(await legible(page)).toEqual([]);
  const { looks } = server;
  await expect.poll(() => server.looks, { timeout: 20_000 }).toBeGreaterThan(looks); // it looks by itself
  server.now = active;
  await expect(page.getByRole('heading', { name: 'Ya tienes el plan Constructora' })).toBeVisible();
  await expect(page.getByText('El próximo cobro será el 19 ene 2030: $1,390.84, IVA incluido.')).toBeVisible();
  expect(await legible(page)).toEqual([]);
  await page.getByRole('link', { name: 'Ver mi plan' }).click();
  await expect(page.getByRole('region', { name: 'Plan Constructora' })).toBeVisible();
});

test('what is owed is paid on the page of the provider', async ({ page }) => {
  await enter(page, owed);
  await provider(page);
  let answer: object = refusal(409, 'INVALID_TRANSITION', 'Todavía no hay un recibo para pagar. Inténtalo en una hora; si sigue igual, cancela tu plan y contrátalo otra vez.');
  const sent: Record<string, unknown>[] = [];
  await page.route(checkout, (route) => { sent.push(route.request().postDataJSON()); return route.fulfill(answer); });
  const button = page.getByRole('button', { name: 'Pagar lo pendiente' });
  await button.click();
  await expect(page.getByText(/Todavía no hay un recibo para pagar/)).toBeVisible();
  expect(await legible(page)).toEqual([]);
  answer = { json: { url: pay } };
  await button.click();
  await expect(page).toHaveURL(pay);
  // With the date of the plan that is owed: the server refuses it if it would hire another one.
  expect(sent.at(-1)).toMatchObject({ plan: 'builder', first_charge_at: owed.first_charge_at });
});
