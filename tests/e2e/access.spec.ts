import { expect, test, type Page } from '@playwright/test';
import { legible } from './legible';

/** The server answers `status` and `body` to one step, and gives what it received. */
async function answer(page: Page, action: string, status: number, body: object) {
  const received: object[] = [];
  await page.route(`**/api/auth/${action}`, (route) => {
    received.push(route.request().postDataJSON());
    return route.fulfill({ status, json: body });
  });
  return received;
}
const wrong = (fields: object) => ({ error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos marcados.', fields } });

async function register(page: Page) {
  await page.goto('/crear-cuenta');
  await page.getByLabel('Nombre completo').fill('Persona de Prueba');
  await page.getByLabel('Correo').fill('persona@ejemplo.test');
  await page.getByLabel('Teléfono').fill('771 555 0100');
  await page.getByLabel('Contraseña').fill('Obra segura 1');
  await page.getByLabel('Acepto los términos').check();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
}

async function askCode(page: Page) {
  await page.goto('/recuperar');
  await page.getByLabel('Correo').fill('persona@ejemplo.test');
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await expect(page.getByRole('heading', { name: 'Nueva contraseña' })).toBeVisible();
}

for (const path of ['/entrar', '/crear-cuenta', '/verificar', '/recuperar', '/recuperar/codigo']) {
  test(`${path} has no accessibility violations and fits in 320 px`, async ({ page }) => {
    await answer(page, 'sign-up', 200, { next: 'verify' });
    await answer(page, 'recover', 200, { next: 'reset' });
    if (path === '/verificar') await register(page);
    else if (path === '/recuperar/codigo') await askCode(page);
    else await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    if (path === '/verificar') await expect(page.getByText('Lo enviamos a persona@ejemplo.test.')).toBeVisible();
    expect(await legible(page)).toEqual([]);
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
}

test('registering leads to the code, and neither the email nor the password travel in the address', async ({ page }) => {
  const sent = await answer(page, 'sign-up', 200, { next: 'verify' });
  await register(page);
  await expect(page.getByRole('heading', { name: 'Escribe el código de 6 dígitos' })).toBeVisible();
  expect(sent).toEqual([{ name: 'Persona de Prueba', email: 'persona@ejemplo.test', phone: '771 555 0100', password: 'Obra segura 1', accept_terms: true, accept_promotions: false }]);
  expect(new URL(page.url()).search).toBe('');

  const codes = await answer(page, 'verify', 422, wrong({ code: 'El código no es correcto o ya venció. Pide otro.' }));
  const code = page.getByLabel('Código de 6 dígitos');
  await code.fill('123 456');
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(code).toHaveAccessibleDescription('El código no es correcto o ya venció. Pide otro.');
  expect(codes).toEqual([{ email: 'persona@ejemplo.test', code: '123456' }]);

  await answer(page, 'resend', 200, { next: 'verify' });
  await page.getByRole('button', { name: 'Reenviar código' }).click();
  await expect(page.getByRole('dialog', { name: 'Código reenviado' })).toContainText('Te enviamos otro código a persona@ejemplo.test.');
  await page.getByRole('button', { name: 'Entendido' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('each wrong field says what to do, and what was written stays', async ({ page }) => {
  await answer(page, 'sign-up', 422, wrong({ phone: 'Escribe los 10 dígitos del teléfono.', accept_terms: 'Acepta los términos y el aviso de privacidad para crear tu cuenta.' }));
  await register(page);
  await expect(page.getByLabel('Teléfono')).toHaveAccessibleDescription('Escribe los 10 dígitos del teléfono.');
  await expect(page.getByLabel('Acepto los términos')).toHaveAccessibleDescription(/Acepta los términos/);
  await expect(page.getByLabel('Nombre completo')).toHaveValue('Persona de Prueba');
});

test('before asking for data it says what they are for, and both texts open without losing what was written', async ({ page, context }) => {
  const sent = await answer(page, 'sign-up', 200, { next: 'verify' });
  await page.goto('/crear-cuenta');
  await expect(page.getByText(/usará tu nombre, correo, teléfono/)).toBeVisible();
  // This server is as production without the data of the company.
  await expect(page.locator('.cc-alert')).toContainText('Todavía no abrimos el registro');
  // In the order of the annex: the uses, the optional box, how to limit them, and then the data.
  const order = await page.locator('.cc-access__form').innerText();
  const at = [/usará tu nombre/, /Acepto recibir novedades/, /Aviso completo: http/, /Nombre completo/].map((part) => order.search(part));
  expect(at).toEqual(at.toSorted((a, b) => a - b));
  expect(at[0]).toBeGreaterThan(-1);
  const [accept, promotions] = [page.getByLabel('Acepto los términos'), page.getByLabel(/Acepto recibir novedades y promociones/)];
  await expect(accept).not.toBeChecked();
  await expect(promotions).not.toBeChecked();
  await page.getByLabel('Nombre completo').fill('Persona de Prueba');
  for (const [name, title] of [['términos', 'Términos y condiciones de ContruControl'], ['aviso de privacidad', 'Aviso de privacidad de ContruControl'], [/\/privacidad$/, 'Aviso de privacidad de ContruControl']] as const) {
    const opened = context.waitForEvent('page');
    await page.getByRole('link', { name, exact: true }).click();
    const text = await opened;
    await expect(text.getByRole('heading', { level: 1 })).toHaveText(title);
    // Nothing to go back to in a new tab.
    await text.getByRole('button', { name: 'Regresar' }).click();
    await expect(text).toHaveURL('/');
    await text.close();
  }
  await expect(accept).not.toBeChecked();
  await expect(page.getByLabel('Nombre completo')).toHaveValue('Persona de Prueba');
  await promotions.check();
  await accept.check();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect.poll(() => sent).toMatchObject([{ accept_terms: true, accept_promotions: true }]);
});

test('entering says what failed: the password, the server or the signal', async ({ page, context }) => {
  await page.goto('/entrar');
  await page.getByLabel('Correo').fill('persona@ejemplo.test');
  await page.getByLabel('Contraseña').fill('otra');
  const enter = page.getByRole('button', { name: 'Entrar' });
  const problem = page.locator('.cc-alert[role=alert]');
  await answer(page, 'sign-in', 401, { error: { code: 'INVALID_CREDENTIALS', message: 'El correo o la contraseña no son correctos.' } });
  await enter.click();
  await expect(problem).toHaveText('El correo o la contraseña no son correctos.');
  await page.unroute('**/api/auth/sign-in');
  await page.route('**/api/auth/sign-in', (route) => route.fulfill({ status: 502, body: '<html>' }));
  await enter.click();
  await expect(problem).toHaveText('Algo falló de nuestro lado. Inténtalo de nuevo.');
  await page.unroute('**/api/auth/sign-in');
  await context.setOffline(true);
  await enter.click();
  await expect(problem).toHaveText('Sin conexión. Conéctate a internet e intenta de nuevo.');
});

test('from the first screen a person can enter, and nobody arrives at the start without a session', async ({ page, isMobile }) => {
  await page.route('**/api/me', (route) => route.fulfill({ status: 401, json: {} }), { times: 1 });
  await page.goto('/inicio');
  await expect(page).toHaveURL('/entrar');
  await page.route('**/api/me', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await page.goto('/inicio');
  await expect(page.locator('.cc-alert[role=alert]')).toHaveText(/No pudimos cargar tu cuenta/);
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Persona de Prueba' }, organization: { name: 'Constructora de Prueba', role: 'admin' } } }));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('heading', { name: isMobile ? 'Hola, Persona de Prueba' : /^Resumen de / })).toBeVisible();
  await answer(page, 'sign-out', 200, { next: 'sign-in' });
  await page.getByRole('button', { name: /^Mi cuenta/ }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL('/entrar');
  await page.goto('/');
  await page.getByRole('link', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Entra a tu cuenta' })).toBeVisible();
});

test('a forgotten password is changed with a code, written twice', async ({ page }) => {
  await answer(page, 'recover', 200, { next: 'reset' });
  const sent = await answer(page, 'reset', 200, { next: 'sign-in' });
  await askCode(page);
  await page.getByLabel('Código de 6 dígitos').fill('123456');
  await page.getByLabel('Contraseña nueva').fill('Obra segura 2');
  const again = page.getByLabel('Repite la contraseña');
  await again.fill('Obra segura 3');
  const save = page.getByRole('button', { name: 'Guardar contraseña' });
  await save.click();
  await expect(again).toHaveAccessibleDescription('Las contraseñas no son iguales.');
  expect(sent).toEqual([]);
  await again.fill('Obra segura 2');
  await save.click();
  await expect(page.getByRole('status').filter({ hasText: 'Guardamos tu contraseña nueva. Entra con ella.' })).toBeVisible();
  expect(sent).toEqual([{ email: 'persona@ejemplo.test', code: '123456', password: 'Obra segura 2' }]);
});

test('a wrong code keeps the person in the screen, and says it', async ({ page }) => {
  await answer(page, 'recover', 200, { next: 'reset' });
  await answer(page, 'reset', 422, wrong({ code: 'El código no es correcto o ya venció. Pide otro.' }));
  await askCode(page);
  await page.getByLabel('Código de 6 dígitos').fill('123456');
  await page.getByLabel('Contraseña nueva').fill('Obra segura 2');
  await page.getByLabel('Repite la contraseña').fill('Obra segura 2');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.getByLabel('Código de 6 dígitos')).toHaveAccessibleDescription(/ya venció/);
  await expect(page).toHaveURL('/recuperar/codigo');
});

test('without a requested code, the new password says where to ask for it', async ({ page }) => {
  await page.goto('/recuperar/codigo');
  await page.getByRole('link', { name: 'Pedir otro código' }).click();
  await expect(page.getByRole('heading', { name: 'Recupera tu acceso' })).toBeVisible();
});

test('who has the two steps on enters with a code, or with a recovery code', async ({ page }) => {
  await answer(page, 'sign-in', 200, { next: 'code' });
  const sent = await answer(page, 'second-step', 422, wrong({ code: 'El código no es correcto.' }));
  await page.goto('/entrar');
  await page.getByLabel('Correo').fill('persona@ejemplo.test');
  await page.getByLabel('Contraseña').fill('Obra segura 1');
  await page.getByRole('button', { name: 'Entrar' }).click();
  const code = page.getByLabel('Código de 6 dígitos');
  await code.fill('123456');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(code).toHaveAccessibleDescription('El código no es correcto.');
  await expect(page).toHaveURL('/entrar');
  expect(await legible(page)).toEqual([]);
  await page.getByRole('button', { name: '¿Perdiste tu teléfono?' }).click();
  // Whoever has neither the phone nor a code reads the other way out.
  await expect(page.getByText('¿Tampoco tienes un código? Pide a otro Admin de tu empresa que quite tus dos pasos en «Equipo y permisos».')).toBeVisible();
  expect(await legible(page)).toEqual([]);
  await page.getByLabel('Código de recuperación').fill('abcde-23456');
  await page.unroute('**/api/auth/second-step');
  const last = await answer(page, 'second-step', 200, { next: 'home' });
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.waitForURL((url) => url.pathname !== '/entrar' || last.length > 0);
  await expect.poll(() => last).toEqual([{ recovery_code: 'abcde-23456' }]);
  expect(sent).toEqual([{ code: '123456' }]);
});

test('entering where the notices were of somebody else leaves the browser without them', async ({ page }) => {
  const ended: string[] = [];
  await page.exposeFunction('ended', () => ended.push('one'));
  await page.addInitScript(() => {
    const device = { unsubscribe: async () => { await (globalThis as unknown as { ended: () => Promise<void> }).ended(); return true; } };
    const worker = { pushManager: { getSubscription: async () => device } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(worker), getRegistration: async () => worker, register: async () => worker } });
  });
  for (const [rings, times] of [[true, 0], [false, 1]] as const) {
    await page.unroute('**/api/auth/sign-in');
    const sent = await answer(page, 'sign-in', 200, { next: 'home', rings });
    await page.goto('/entrar');
    await page.getByLabel('Correo').fill('persona@ejemplo.test');
    await page.getByLabel('Contraseña').fill('Obra segura 1');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect.poll(() => sent.length).toBe(1);
    await page.waitForURL((url) => url.pathname !== '/entrar' || url.search !== '');
    expect(ended).toHaveLength(times);
  }
});
