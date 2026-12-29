import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const company = {
  name: 'Constructora de Prueba', tax_regime: 'Régimen Simplificado de Confianza', rfc: null, address: 'Av. Principal 123, Centro, Pachuca', phone: '7715550100', document_header_text: null,
  document_footer_text: 'Gracias por su confianza', document_primary_color: '#E87722', tax_rate: '0.16', quote_validity_days: 30, progress_gap_alert: '0.1', auto_approve_limit_cents: 2_000_00, manager_approve_limit_cents: 20_000_00, logo_file_id: null, version: 3,
};

async function open(page: Page, role = 'admin', path = '/ajustes/empresa', found: object = company) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { profile: { name: 'Roberto López' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: [], limits: company } } }));
  await page.route('**/api/settings/organization', (route) => route.fulfill({ json: found }));
  await page.goto(path);
}
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

test('the index leads to each section, and only to whoever may see it', async ({ page }) => {
  await open(page, 'admin', '/ajustes');
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await expect(page.getByRole('link', { name: /Equipo y permisos/ })).toHaveAttribute('href', '/ajustes/equipo');
  await page.getByRole('link', { name: /Empresa y documentos/ }).click();
  await expect(page).toHaveURL('/ajustes/empresa');
  await open(page, 'resident', '/ajustes');
  await expect(page.getByRole('button', { name: 'Cerrar sesión' }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Empresa y documentos/ })).toHaveCount(0);
  await page.goto('/ajustes/empresa');
  await expect(page.getByRole('heading', { name: 'No tienes acceso a esta sección' })).toBeVisible();
});

test('an Admin saves the data, and what is wrong is told in its field', async ({ page }, { project }) => {
  await open(page);
  await expect(page.getByLabel('IVA %')).toHaveValue('16');
  await expect(page.getByLabel('Brecha de avance %')).toHaveValue('10');
  expect(await violations(page)).toEqual([]);
  const sent: object[] = [];
  let answer: { status: number; json: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Revisa los datos de la empresa.', fields: { rfc: 'Revisa el RFC: 12 o 13 letras y números.' } } } };
  await page.route('**/api/settings/organization', (route) => {
    if (route.request().method() !== 'PATCH') return route.fulfill({ json: { ...company, rfc: 'XAXX010101000', version: 4 } });
    sent.push(route.request().postDataJSON());
    return route.fulfill(answer);
  });
  await page.getByLabel('RFC').fill('XAXX');
  await page.getByLabel('IVA %').fill('8,5');
  await page.getByLabel('Brecha de avance %').fill('12,5');
  await page.getByLabel('Validez de cotización, días').fill('15');
  const save = page.getByRole('button', { name: 'Guardar cambios' });
  await save.click();
  await expect(page.getByLabel('RFC')).toHaveAccessibleDescription(/Revisa el RFC/);
  await expect(page.getByLabel('IVA %')).toHaveValue('8,5'); // nothing written is lost
  answer = { status: 200, json: company };
  await page.getByLabel('RFC').fill('XAXX010101000');
  await save.click();
  await expect(page.getByText('Guardamos los datos de la empresa.')).toBeVisible();
  const { logo_file_id: _, ...fields } = company;
  expect(sent.at(-1)).toEqual({ ...fields, rfc: 'XAXX010101000', tax_rate: '0.085', progress_gap_alert: '0.125', quote_validity_days: 15, document_header_text: '', document_primary_color: '#e87722' });
  const [logo, form] = [(await page.getByRole('region', { name: 'Logo' }).boundingBox())!, (await page.locator('#company').boundingBox())!];
  if (project.name === 'phone') {
    expect(logo.y + logo.height).toBeLessThanOrEqual(form.y);
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } else {
    expect(form.x + form.width).toBeLessThanOrEqual(logo.x); // beside the data
    expect(Math.round(logo.y)).toBe(Math.round(form.y));
  }
});

test('a change of somebody else is not overwritten', async ({ page }) => {
  await open(page);
  await page.getByLabel('Nombre').fill('Otro nombre');
  await page.route('**/api/settings/organization', (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: 'Alguien cambió estos datos. Revisa los actuales.' } } }) : route.fulfill({ json: { ...company, name: 'Constructora Nueva', version: 4 } })));
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('button', { name: 'Ver los datos actuales' }).click();
  await expect(page.getByLabel('Nombre')).toHaveValue('Constructora Nueva');
});

test('a manager consults the data without changing it, and a failure can be tried again', async ({ page }) => {
  await open(page, 'manager');
  await expect(page.getByLabel('RFC')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Guardar cambios' })).toHaveCount(0);
  await expect(page.getByText('Solo un Admin puede cambiar estos datos.')).toBeVisible();
  await page.route('**/api/settings/organization', (route) => route.abort());
  await page.reload();
  await expect(page.getByText('Conéctate a internet e intenta de nuevo.')).toBeVisible();
  await page.route('**/api/settings/organization', (route) => route.fulfill({ json: company }));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByLabel('Nombre')).toHaveValue('Constructora de Prueba');
});

test('the preview follows what is written, and a logo is saved without losing it', async ({ page }) => {
  await open(page);
  await page.route('**/api/files/*', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>' }));
  const paper = page.getByRole('region', { name: 'Vista previa de tus documentos' });
  await expect(paper).toContainText('Gracias por su confianza');
  await page.getByLabel('Texto al inicio de tus documentos').fill('Obra con garantía');
  await page.getByLabel('Color de tus documentos').fill('#1d4ed8');
  await expect(paper).toContainText('Obra con garantía');
  await expect(paper.locator('.cc-paper__band')).toHaveCSS('background-color', 'rgb(29, 78, 216)');

  let answer: { status: number; json: object } = { status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Elige una imagen PNG, JPG o SVG.' } } };
  const asked: string[] = [];
  await page.route('**/api/settings/organization/logo?*', (route) => { asked.push(`${route.request().method()} ${new URL(route.request().url()).search}`); return route.fulfill(answer); });
  await page.getByRole('button', { name: 'Subir logo' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tu logo' });
  const image = { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') };
  await sheet.getByLabel('Elegir archivo').setInputFiles(image);
  await expect(sheet.getByRole('alert')).toContainText('Elige una imagen PNG, JPG o SVG.');
  expect(await violations(page)).toEqual([]);
  answer = { status: 200, json: { ...company, logo_file_id: 'nuevo', version: 4 } };
  await sheet.getByLabel('Elegir archivo').setInputFiles(image);
  await expect(sheet).toBeHidden();
  await expect(paper.getByRole('img', { name: 'Logo de la empresa' })).toBeVisible();
  await expect(page.getByLabel('Texto al inicio de tus documentos')).toHaveValue('Obra con garantía');

  const saved = page.waitForRequest((request) => request.method() === 'PATCH');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  expect((await saved).postDataJSON()).toMatchObject({ version: 4, document_header_text: 'Obra con garantía', document_primary_color: '#1d4ed8' });
  expect(asked).toEqual(['PUT ?version=3', 'PUT ?version=3']);
});
