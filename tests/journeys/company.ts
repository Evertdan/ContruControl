import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, expect, type Page } from '@playwright/test';
import pg from 'pg';

/** A phone and a desktop write the same thing twice, and only one is seen. */
export const seen = (page: Page, role: Parameters<Page['getByRole']>[0], name: string | RegExp) => page.getByRole(role, { name, exact: typeof name === 'string' }).filter({ visible: true }).first();

/** The row of a list that says this, as a card on a phone or in the table of a desktop. */
export const row = (page: Page, text: string | RegExp) => page.locator('li, tr').filter({ hasText: text, visible: true }).first();
export const expectText = (page: Page, text: string) => expect(page.getByText(text, { exact: true }).filter({ visible: true }).first()).toBeVisible();

/** Each amount beside its name, in one part of the screen or in all of it. */
export async function expectFacts(page: Page, region: string | RegExp | undefined, amounts: Record<string, string>) {
  const scope = region ? page.getByRole('region', { name: region }) : page.locator('body');
  for (const [name, amount] of Object.entries(amounts)) await expect(scope.locator('dl > div').filter({ has: page.getByText(name, { exact: true }) })).toContainText(amount);
}

/** Draws a line where somebody signs. */
export async function sign(page: Page, label: string) {
  const pad = page.getByRole('img', { name: label });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 60, { steps: 4 });
  await page.mouse.up();
}

/** The last thing like this that arrived at this address. Long lines of an email come cut. */
async function received(email: string, pattern: RegExp): Promise<string> {
  const mail = join(process.env.JOURNEYS_DIR!, `${email}.eml`);
  const read = () => (existsSync(mail) ? [...readFileSync(mail, 'utf8').replace(/=\r\n/g, '').matchAll(pattern)].at(-1)?.[1] : undefined);
  await expect.poll(read, { message: `${pattern} for ${email}` }).toBeDefined();
  return read()!;
}

/** A person registers on the screen with the code of their email. */
async function register(page: Page, person: string, email: string) {
  await page.goto('/crear-cuenta');
  for (const [label, value] of [['Nombre completo', person], ['Correo', email], ['Teléfono', '5500000000'], ['Contraseña', 'Solo-para-pruebas-1']] as const) await page.getByLabel(label).fill(value);
  await page.getByLabel('Acepto los términos').check();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await page.waitForURL('**/verificar');
  await page.getByLabel('Código de 6 dígitos').fill(await received(email, / es (\d{6})\./g));
  await page.getByRole('button', { name: 'Verificar' }).click();
  // Going elsewhere before the app settles races with its own navigation.
  await page.getByRole('heading', { name: 'Elige una empresa' }).waitFor();
}

/** A person registers and creates a company, all on the screen. Gives its id. */
export async function openCompany(page: Page, person: string, company: string): Promise<string> {
  await register(page, person, `${randomUUID()}@ejemplo.test`);
  await page.goto('/crear-empresa');
  await page.getByLabel('Nombre de la empresa').fill(company);
  await page.getByRole('button', { name: 'Crear empresa' }).click();
  await page.waitForURL('**/inicio');
  return (await api<{ organization: { id: string } }>(page, 'GET', '/api/me')).organization.id;
}

/** Asks the server with the session of the browser. Only to prepare what a journey starts from. */
export async function api<T = { id: string }>(page: Page, method: string, path: string, body?: object): Promise<T> {
  const { status, answer } = await page.evaluate(async ([verb, url, sent]) => {
    const response = await fetch(url, { method: verb, ...(sent && { headers: { 'content-type': 'application/json' }, body: sent }) });
    return { status: response.status, answer: await response.json() };
  }, [method, path, body && JSON.stringify(body)] as const);
  expect(status, `${method} ${path}: ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
}

/** Somebody else of the team, in their own browser, with the invitation of their email. */
export async function joinCompany(admin: Page, browser: Browser, person: string, role: string, project_ids: string[]): Promise<Page> {
  const email = `${randomUUID()}@ejemplo.test`;
  await api(admin, 'POST', '/api/settings/team', { email, role, project_ids });
  const page = await (await browser.newContext()).newPage();
  await register(page, person, email);
  await page.goto(await received(email, /(\/invitacion\/[\w.-]+)/g));
  await page.getByRole('button', { name: 'Aceptar invitación' }).click();
  await page.waitForURL('**/inicio');
  return page;
}

export type Concept = { name: string; unit: string; quantity: string; unit_price_cents: number };
/** An active project of a new client, with its budget in one category. */
export async function addProject(page: Page, client: string, project: { name: string; contract_cents: number; advance_rate: string }, concepts: Concept[]): Promise<string> {
  const [client_id, id, budget_category_id] = [randomUUID(), randomUUID(), randomUUID()];
  await api(page, 'POST', '/api/clients', { id: client_id, name: client, contact_name: client, phone: '5500000001' });
  await api(page, 'POST', '/api/projects', { id, client_id, location: 'Puebla', start_date: '2026-01-05', execution_days: 90, ...project });
  await api(page, 'POST', `/api/projects/${id}/budget-categories`, { id: budget_category_id, name: 'Obra negra' });
  for (const one of concepts) await api(page, 'POST', `/api/projects/${id}/budget-items`, { id: randomUUID(), budget_category_id, unit_cost_cents: 100, ...one });
  return id;
}

/** What the base keeps, read with the role of the app and only of this company. */
export async function saved(company: string, query: string): Promise<Record<string, unknown>[]> {
  const base = new pg.Client(process.env.INTEGRATION_DATABASE_URL);
  await base.connect();
  try {
    await base.query("select set_config('app.organization_id', $1, false)", [company]);
    return (await base.query(query)).rows;
  } finally {
    await base.end();
  }
}
