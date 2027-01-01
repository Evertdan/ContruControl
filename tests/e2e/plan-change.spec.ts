import { expect, type Page, test } from '@playwright/test';
import type { Quote } from '@/app/(privado)/ajustes/plan/switch';
import type { previewChange } from '@/core/billing/application/change-plan';
import { legible } from './legible';
import { active, enter, refusal, type Subscription } from './plan';

const day = active.next_charge_at!;
type Preview = Awaited<ReturnType<typeof previewChange>>;
/** The screen reads what the server really answers. */
const asRead = (one: Preview): Quote => one;
const nothing = { subtotal_cents: 0, tax_cents: 0, total_cents: 0 };
const [independent, , company] = active.plans as [Subscription['plans'][number], Subscription['plans'][number], Subscription['plans'][number]];
const quoteOf = ({ name, price_cents, tax_cents, total_cents }: Subscription['plans'][number], more: Partial<Preview>): Preview => ({ plan: 'company', name, starts_at: null, due: nothing, days_left: 0, subtotal_cents: price_cents, tax_cents, total_cents, next_charge_at: day, consent_text: `Autorizo el cambio a ${name}.`, ...more });
const bigger = quoteOf(company, { due: { subtotal_cents: 900_00, tax_cents: 144_00, total_cents: 1_044_00 }, days_left: 15 });
const smaller = quoteOf(independent, { plan: 'independent', starts_at: day });
const lowered: Subscription = { ...active, next_plan: 'independent', hired_price: { subtotal_cents: 399_00, tax_cents: 63_84, total_cents: 462_84 } };

/** What the server answers, which can be changed later, and what was sent. */
async function serve(page: Page, quote: Preview, after: Subscription) {
  const server = { quote: { json: asRead(quote) } as Answer, answer: { json: after } as Answer, sent: [] as Record<string, unknown>[] };
  await page.route('**/api/settings/subscription/change**', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill(server.quote);
    server.sent.push(route.request().postDataJSON());
    await new Promise((done) => setTimeout(done, 300));
    return route.fulfill(server.answer);
  });
  return server;
}
type Answer = { status?: number; json?: object };
/** A phone goes to another page; a desktop opens it over the plans. */
const choose = (page: Page, isMobile: boolean, name: string) => page.getByRole(isMobile ? 'link' : 'button', { name }).click();
const press = (page: Page, name: string) => page.getByRole('button', { name }).filter({ visible: true });
const shows = async (page: Page, ...parts: (string | RegExp)[]) => { for (const part of parts) await expect(page.getByText(part).filter({ visible: true }).first()).toBeVisible(); };

test('a bigger plan says what is charged today and then each month, and is charged once', async ({ page, isMobile }) => {
  await enter(page, active);
  const { sent } = await serve(page, bigger, { ...active, plan: 'company', limits: { users: 30, projects: null }, hired_price: { subtotal_cents: 2_999_00, tax_cents: 479_84, total_cents: 3_478_84 } });
  await expect(page.getByText(/^(Elegir|Seguir con|Cambiar a Constructora)/)).toHaveCount(0);
  await choose(page, isMobile, 'Cambiar a Empresa');
  await shows(page, 'Diferencia por 15 días', '$900.00', '$144.00', 'Se cobra hoy', '$1,044.00', /Desde el 19 ene 2030 se cobran \$3,478\.84, IVA incluido, cada mes/);
  expect(await legible(page)).toEqual([]);
  await press(page, 'Pagar y cambiar de plan').click();
  await shows(page, 'Para cambiar de plan, autoriza el cobro.');
  expect(sent).toEqual([]);
  await page.getByLabel(bigger.consent_text).check();
  await press(page, 'Pagar y cambiar de plan').dblclick();
  await shows(page, 'Ya tienes el plan Empresa');
  expect(sent).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), plan: 'company', due_cents: 1_044_00, total_cents: 3_478_84, next_charge_at: day, accepts_charges: true }]);
  expect(await legible(page)).toEqual([]);
});

test('a card that does not pay changes nothing, and another amount has to be accepted again', async ({ page, isMobile }) => {
  await enter(page, active);
  const server = await serve(page, bigger, active);
  await choose(page, isMobile, 'Cambiar a Empresa');
  await page.getByLabel(bigger.consent_text).check();
  const declined = 'No se pudo cobrar la diferencia: tu banco rechazó la tarjeta o pide confirmar el pago. No se cobró nada y tu plan sigue igual.';
  server.answer = { status: 500, json: {} };
  await press(page, 'Pagar y cambiar de plan').click();
  await shows(page, 'Algo falló de nuestro lado. Inténtalo de nuevo.');
  server.answer = refusal(409, 'INVALID_TRANSITION', declined);
  await press(page, 'Pagar y cambiar de plan').click();
  await shows(page, declined);
  expect(await legible(page)).toEqual([]);
  server.quote = { json: { ...bigger, due: { subtotal_cents: 840_00, tax_cents: 134_40, total_cents: 974_40 }, days_left: 14, consent_text: 'Autorizo otro monto.' } };
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await shows(page, 'Diferencia por 14 días', '$974.40');
  await expect(page.getByLabel('Autorizo otro monto.')).not.toBeChecked();
  await page.getByLabel('Autorizo otro monto.').check();
  await press(page, 'Pagar y cambiar de plan').click();
  await expect.poll(() => server.sent.length).toBe(3);
  const ids = server.sent.map(({ id }) => id);
  expect([ids[0] === ids[1], ids[1] === ids[2]]).toEqual([true, false]);
});

test('a smaller plan starts with the next charge, says what does not fit and can be taken back', async ({ page, isMobile }) => {
  const shown = await enter(page, active);
  const server = await serve(page, smaller, lowered);
  await choose(page, isMobile, 'Cambiar a Independiente');
  await shows(page, 'Hoy no se cobra nada. Sigues con Constructora hasta el 19 ene 2030. Ese día empieza Independiente y se hace el siguiente cobro. No se devuelve nada de lo pagado.', '$462.84', 'Este plan incluye 2 personas y tienes 3. Lo que ya tienes sigue igual, pero no podrás agregar más.');
  expect(await legible(page)).toEqual([]);
  await page.getByLabel(smaller.consent_text).check();
  await press(page, 'Cambiar de plan').click();
  await shows(page, 'Tu plan cambiará a Independiente');
  expect(server.sent[0]).toMatchObject({ plan: 'independent', due_cents: 0 });
  shown.now = lowered;
  await page.goto('/ajustes/plan');
  await shows(page, 'Ese día tu plan cambia a Independiente. Hasta entonces sigues con Constructora.', 'Siguiente cobro');
  await expect(page.getByText(/^Cambiar a Independiente/)).toHaveCount(0);
  expect(await legible(page)).toEqual([]);
  server.quote = { json: quoteOf(active.plans[1]!, { plan: 'builder' }) };
  server.answer = { json: active };
  await choose(page, isMobile, 'Seguir con Constructora');
  await shows(page, 'Hoy no se cobra nada. El siguiente cobro se hace el 19 ene 2030.');
  await page.getByLabel('Autorizo el cambio a Constructora.').check();
  await press(page, 'Seguir con este plan').click();
  await shows(page, 'Ya tienes el plan Constructora');
});

test('what the change costs can take a while, fail or be refused, and nothing can be accepted meanwhile', async ({ page }) => {
  await enter(page, active);
  const server = await serve(page, bigger, active);
  const gate = Promise.withResolvers<void>();
  await page.route('**/change?**', async (route) => { await gate.promise; await route.fallback(); }, { times: 1 });
  server.quote = { status: 500, json: {} };
  await page.goto('/ajustes/plan/contratar?plan=company');
  await expect(page.getByRole('status', { name: 'Calculando el cambio' })).toBeVisible();
  gate.resolve();
  await shows(page, 'No pudimos calcular el cambio');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.route('**/change?**', (route) => route.abort(), { times: 1 }); // without a signal
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await shows(page, 'Conéctate a internet e intenta de nuevo.');
  server.quote = refusal(409, 'INVALID_TRANSITION', 'Tu plan se está renovando en este momento.');
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await shows(page, 'No se puede cambiar a este plan');
  expect(await legible(page)).toEqual([]);
});
