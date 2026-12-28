import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const person = (changes: object) => ({ id: crypto.randomUUID(), name: null, role: 'resident', status: 'active', last_access_at: null, invited_at: new Date().toISOString(), expires_at: null, is_me: false, ...changes });
const ana = person({ id: 'ana', email: 'ana@despacho.test', role: 'accountant', status: 'pending', invited_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), expires_at: new Date(Date.now() + 86_400_000).toISOString() });
const late = person({ id: 'late', email: 'tarde@ejemplo.test', status: 'pending', expires_at: new Date(Date.now() - 1000).toISOString() });
const unsent = person({ id: 'unsent', email: 'luis@ejemplo.test', status: 'pending' });
const people = [person({ name: 'Roberto López', email: 'roberto@ejemplo.test', role: 'admin', is_me: true }), person({ name: 'María Pérez', email: 'maria@ejemplo.test', role: 'manager', last_access_at: new Date().toISOString() })];

/** The list of a phone and the table of a desktop are both in the page; only one is seen. */
const seen = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });

async function open(page: Page, items: object[], role = 'admin') {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Roberto López' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: { auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00 } } } }));
  await page.route('**/api/settings/team', (route) => route.fulfill({ json: { items } }));
  await page.goto('/ajustes');
  await expect(page).toHaveURL('/ajustes/equipo');
}

test('the team shows who works and who has not accepted', async ({ page }, { project }) => {
  await open(page, [...people, ana, late, unsent]);
  await expect(page.getByRole('heading', { name: 'Equipo y permisos' })).toBeVisible();
  await expect(seen(page, 'María Pérez')).toBeVisible();
  await expect(seen(page, 'Sin aceptar')).toBeVisible();
  await expect(seen(page, 'Vencida')).toBeVisible();
  await expect(seen(page, 'Sin enviar')).toBeVisible();
  if (project.name === 'desktop') {
    await expect(page.getByRole('row', { name: /María Pérez maria@ejemplo.test Gerente Hoy/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Autorizar gastos Sin límite Hasta \$20,000 No No/ })).toBeVisible();
  } else {
    await expect(seen(page, '5 personas')).toBeVisible();
    await expect(seen(page, 'Contador · enviada hace 2 días')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver qué puede hacer cada rol' })).toHaveAttribute('href', '/ajustes/permisos');
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
});

test('an invitation is sent again or cancelled, and a failure stays in its place', async ({ page }) => {
  await open(page, [...people, ana]);
  const asked: string[] = [];
  let answer: { status: number; json?: object } = { status: 429, json: { error: { code: 'RATE_LIMITED', message: 'Hiciste muchos intentos en poco tiempo.' } } };
  await page.route('**/api/settings/team/invitations/ana', (route) => { asked.push(route.request().method()); return route.fulfill(answer); });
  const row = page.getByRole('button', { name: /ana@despacho.test/ });
  await row.click();
  const sheet = page.getByRole('dialog', { name: 'Reenviar invitación' });
  await expect(sheet).toContainText('Enviaremos otro correo a ana@despacho.test. La invitación anterior deja de funcionar.');
  await sheet.getByRole('button', { name: 'Reenviar' }).click();
  await expect(sheet.getByRole('alert')).toContainText('muchos intentos');
  answer = { status: 200, json: { email_sent: false } };
  await sheet.getByRole('button', { name: 'Reenviar' }).click();
  await expect(seen(page, /el correo no salió/)).toBeVisible();
  answer = { status: 204 };
  await row.click();
  await sheet.getByRole('button', { name: 'Cancelar invitación' }).click();
  await expect(seen(page, 'Cancelaste la invitación de ana@despacho.test.')).toBeVisible();
  expect(asked).toEqual(['POST', 'POST', 'DELETE']);
});

test('a manager only consults, a resident has no access and a failure can be tried again', async ({ page }) => {
  await open(page, [...people, ana], 'manager');
  await expect(seen(page, 'ana@despacho.test')).toBeVisible();
  await expect(page.getByRole('button', { name: /ana@despacho.test/ })).toHaveCount(0);
  await open(page, people, 'resident');
  await expect(page.getByRole('heading', { name: 'No tienes acceso a esta sección' })).toBeVisible();
  await open(page, people);
  await expect(seen(page, 'María Pérez')).toBeVisible(); // else the first load takes the answer meant for the next one
  await page.route('**/api/settings/team', (route) => route.fulfill({ status: 403, json: {} }), { times: 1 }); // the role changed with the screen open
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No tienes acceso a esta sección' })).toBeVisible();
  await page.route('**/api/settings/team', (route) => route.abort(), { times: 1 });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No pudimos cargar tu equipo' })).toBeVisible();
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(seen(page, 'María Pérez')).toBeVisible();
});

test('inviting asks for the email, the role and the projects', async ({ page }, { project }) => {
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'garcia', name: 'Casa García' }, { id: 'norte', name: 'Bodega Norte' }], next_cursor: null } }));
  await open(page, people);
  await page.locator('a, button').filter({ hasText: 'Invitar persona', visible: true }).click();
  const sent: object[] = [];
  let answer: { status: number; json: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la invitación.', fields: { email: 'Esta persona ya está en tu equipo.' } } } };
  await page.route('**/api/settings/team', (route) => (route.request().method() === 'POST' ? (sent.push(route.request().postDataJSON()), route.fulfill(answer)) : route.fallback()));
  const submit = page.getByRole('button', { name: project.name === 'desktop' ? 'Invitar' : 'Enviar invitación', exact: true });
  await expect(page.getByText('Un residente no ve contratos, costos, utilidad ni sueldos.')).toBeVisible();
  await page.getByLabel('Correo').fill('maria@ejemplo.test');
  await page.getByLabel('Casa García').check();
  await submit.click();
  await expect(page.getByLabel('Correo')).toHaveAccessibleDescription(/ya está en tu equipo/);
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  answer = { status: 201, json: { email_sent: true } };
  await page.getByLabel('Correo').fill('nuevo@constructora.test');
  await submit.click();
  await expect(page.getByText('Enviamos la invitación a nuevo@constructora.test.')).toBeVisible();
  expect(sent.at(-1)).toEqual({ email: 'nuevo@constructora.test', role: 'resident', project_ids: ['garcia'] });
});

test('who sees every project is not asked for them, and only an Admin invites', async ({ page }) => {
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await open(page, people);
  await page.goto('/ajustes/equipo/invitar');
  await expect(page.getByText('Todavía no hay obras activas.')).toBeVisible();
  await page.getByRole('radio', { name: /Contador/ }).check();
  await expect(page.getByText('Verá todas las obras de la empresa.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Obras que verá' })).toHaveCount(0);
  await open(page, people, 'manager');
  await page.goto('/ajustes/equipo/invitar');
  await expect(page.getByRole('heading', { name: 'No tienes acceso a esta sección' })).toBeVisible();
});
