import { expect, test, type Page } from '@playwright/test';
import { legible } from './legible';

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
  await page.goto('/ajustes/equipo');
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
  expect(await legible(page)).toEqual([]);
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
  await expect(page.getByText('No pudimos cargar tu equipo')).toBeVisible();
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
  await expect(seen(page, 'Un residente no ve contratos, costos, utilidad ni sueldos.')).toBeVisible();
  await page.getByLabel('Correo').fill('maria@ejemplo.test');
  await page.getByLabel('Casa García').check();
  await submit.click();
  await expect(page.getByLabel('Correo')).toHaveAccessibleDescription(/ya está en tu equipo/);
  expect(await legible(page)).toEqual([]);
  answer = { status: 201, json: { email_sent: true } };
  await page.getByLabel('Correo').fill('nuevo@constructora.test');
  await submit.click();
  await expect(seen(page, 'Enviamos la invitación a nuevo@constructora.test.')).toBeVisible();
  expect(sent.at(-1)).toEqual({ email: 'nuevo@constructora.test', role: 'resident', project_ids: ['garcia'] });
});

test('who sees every project is not asked for them, and only an Admin invites', async ({ page }) => {
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await open(page, people);
  await page.goto('/ajustes/equipo/invitar');
  await expect(seen(page, 'Todavía no hay obras activas.')).toBeVisible();
  await page.getByRole('radio', { name: /Contador/ }).check();
  await expect(seen(page, 'Verá todas las obras de la empresa.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Obras que verá' })).toHaveCount(0);
  await open(page, people, 'manager');
  await page.goto('/ajustes/equipo/invitar');
  await expect(page.getByRole('heading', { name: 'No tienes acceso a esta sección' })).toBeVisible();
});

const luis = person({ id: 'luis', name: 'Luis Hernández', email: 'luis@ejemplo.test', project_ids: ['garcia', 'old'], version: 3 });
test('an Admin changes the role and the projects without losing the ones that are not in the list', async ({ page }, { project }) => {
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'garcia', name: 'Casa García' }, { id: 'norte', name: 'Bodega Norte' }], next_cursor: null } }));
  await open(page, [...people, luis]);
  const edit = () => page.getByRole('button', { name: 'Editar a Luis Hernández' }).click();
  if (project.name === 'desktop') await edit();
  else await page.getByRole('link', { name: /Luis Hernández/ }).click();
  await expect(page.getByLabel('Casa García')).toBeChecked();
  await expect(seen(page, 'También ve 1 obra que no aparece en esta lista.')).toBeVisible();
  const sent: object[] = [];
  let answer: { status: number; json: object } = { status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió a esta persona. Revisa los datos actuales.' } } };
  await page.route('**/api/settings/team/members/luis', (route) => { sent.push(route.request().postDataJSON()); return route.fulfill(answer); });
  await page.getByLabel('Rol').selectOption('manager');
  const save = page.getByRole('button', { name: 'Guardar cambios' });
  await save.click();
  const current = page.getByRole('button', { name: 'Ver los datos actuales' });
  await expect(current).toBeVisible();
  expect(await legible(page)).toEqual([]);
  // It brings what the other person left, and what is saved next starts from there.
  await page.route('**/api/settings/team', (route) => route.fulfill({ json: { items: [...people, { ...luis, role: 'manager', project_ids: ['old'], version: 4 }] } }));
  await current.click();
  if (project.name === 'desktop') await edit();
  await expect(page.getByLabel('Casa García')).not.toBeChecked();
  await expect(page.getByLabel('Rol')).toHaveValue('manager');
  await page.getByLabel('Bodega Norte').check();
  answer = { status: 200, json: luis };
  await save.click();
  await expect(seen(page, 'Guardamos los cambios de Luis Hernández.')).toBeVisible();
  expect(sent.at(-1)).toEqual({ version: 4, role: 'manager', project_ids: ['old', 'norte'] });
});

test('the team is found by name or email without accents, and by state', async ({ page }) => {
  await open(page, [...people, luis, ana]);
  await page.getByLabel('Buscar persona').fill('hernandez');
  await expect(seen(page, 'Luis Hernández')).toBeVisible();
  await expect(seen(page, 'María Pérez')).toHaveCount(0);
  await page.getByLabel('Estado').selectOption('pending');
  await expect(page.getByText('Nadie coincide')).toBeVisible();
  await page.getByLabel('Buscar persona').fill('');
  await expect(seen(page, 'ana@despacho.test')).toBeVisible();
});

test('taking an access away asks who receives the projects', async ({ page }, { project }) => {
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await open(page, [...people.map((one, index) => ({ ...one, id: `p${index}` })), luis]);
  if (project.name === 'desktop') await page.getByRole('button', { name: 'Editar a Luis Hernández' }).click();
  else await page.getByRole('link', { name: /Luis Hernández/ }).click();
  await page.getByRole('button', { name: 'Quitar acceso' }).click();
  const sheet = page.getByRole('dialog', { name: 'Quitar acceso' });
  await expect(sheet).toContainText('Lo que registró se conserva.');
  const sent: object[] = [];
  let answer: { status: number; json?: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa quién recibe las obras.', fields: { transfer_to: 'Elige quién recibe sus obras.' } } } };
  await page.route('**/api/settings/team/members/luis/revoke', (route) => { sent.push(route.request().postDataJSON()); return route.fulfill(answer); });
  const remove = sheet.getByRole('button', { name: 'Quitar acceso' });
  await remove.click();
  const heir = sheet.getByLabel('Pasar sus obras a');
  await expect(heir).toHaveAccessibleDescription(/Elige quién recibe sus obras/);
  expect(await legible(page)).toEqual([]);
  await heir.selectOption('María Pérez');
  answer = { status: 204 };
  await remove.click();
  await expect(seen(page, 'Luis Hernández ya no tiene acceso.')).toBeVisible();
  expect(sent).toEqual([{ transfer_to: null }, { transfer_to: 'p1' }]);
});

test('an Admin removes the two steps of who lost them, with their own password', async ({ page }, { project }) => {
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  const see = async (items: object[]) => {
    await open(page, [...people, ...items]);
    if (project.name === 'desktop') await page.getByRole('button', { name: 'Editar a Luis Hernández' }).click();
    else await page.getByRole('link', { name: /Luis Hernández/ }).click();
    await expect(page.getByRole('button', { name: 'Quitar acceso' })).toBeVisible();
  };
  const start = page.getByRole('button', { name: 'Quitar los dos pasos' });
  await see([{ ...luis, has_two_steps: false }]);
  await expect(start).toHaveCount(0);
  await see([{ ...luis, has_two_steps: true }]);
  await start.click();
  const sheet = page.getByRole('dialog', { name: 'Quitar los dos pasos' });
  await expect(sheet).toContainText('Luis Hernández entrará solo con su contraseña');
  const sent: object[] = [];
  let answer: { status: number; json?: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos marcados.', fields: { password: 'Esta no es tu contraseña.' } } } };
  await page.route('**/api/settings/team/members/luis/two-steps', (route) => { sent.push([route.request().method(), route.request().postDataJSON()]); return route.fulfill(answer); });
  const [password, remove] = [sheet.getByLabel('Tu contraseña'), sheet.getByRole('button', { name: 'Quitar los dos pasos' })];
  await password.fill('Obra segura 1');
  await remove.click();
  await expect(password).toHaveAccessibleDescription(/Esta no es tu contraseña/);
  expect(await legible(page)).toEqual([]);
  answer = { status: 403, json: { error: { code: 'FORBIDDEN', message: 'La persona debe pedirlo a soporte.' } } };
  await remove.click();
  await expect(sheet.getByRole('alert')).toContainText('soporte');
  answer = { status: 204 };
  await remove.click();
  await expect(seen(page, 'Luis Hernández ya puede entrar solo con su contraseña. Le avisamos por correo.')).toBeVisible();
  expect(sent.at(-1)).toEqual(['DELETE', { password: 'Obra segura 1' }]);
});

test('on a desktop, a person is edited in a panel that fills the right side', async ({ page }, { project }) => {
  test.skip(project.name !== 'desktop', 'A phone opens the page of the person');
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await open(page, [...people, luis]);
  await page.getByRole('button', { name: 'Editar a Luis Hernández' }).click();
  const sheet = page.getByRole('dialog', { name: 'Editar persona' });
  await expect(sheet).toContainText('Luis Hernández');
  const { width, height } = page.viewportSize()!;
  await expect.poll(async () => {
    const box = (await sheet.boundingBox())!;
    return [box.x + box.width, box.y, box.height].map(Math.round);
  }).toEqual([width, 0, height]);
  // The other panels stay in the center.
  await sheet.getByRole('button', { name: 'Quitar acceso' }).click();
  const box = (await page.getByRole('dialog', { name: 'Quitar acceso' }).boundingBox())!;
  expect(Math.abs(box.x * 2 + box.width - width)).toBeLessThan(20);
});
