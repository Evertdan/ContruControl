import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const base = { id: 'e1', version: 3, folio: 'EST-2026-0003', status: 'sent', status_reason: null, created_by: 'ana', project_id: 'p1', issue_date: '2026-01-22', due_date: '2026-01-29', notes: null, total_cents: 30_044_00, signed_pdf_file_id: null, photos: [], items: [], signatures: [] as object[] };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, { more = {}, role = 'manager' } = {}) {
  const server = { failsOn: '', signatures: [] as Record<string, unknown>[], uploads: 0 };
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Roberto López' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/projects/p1', (route) => route.fulfill({ json: { id: 'p1', name: 'Casa García', client_name: 'Juan García' } }));
  await page.route('**/api/settings/profile', (route) => route.fulfill({ json: { name: 'Roberto López', has_signature: role === 'admin' } }));
  await page.route('**/api/settings/profile/signature', (route) => route.fulfill({ body: png, contentType: 'image/png' }));
  await page.route('**/api/files**', (route) => { server.uploads += 1; return route.fulfill({ json: { upload: null } }); });
  await page.route('**/api/files/firma-1', (route) => route.fulfill({ body: png, contentType: 'image/png' }));
  await page.route(/\/api\/estimates\/e1/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { ...base, ...more } });
    const body = route.request().postDataJSON();
    if (server.failsOn && body.party === server.failsOn) {
      server.failsOn = '';
      return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'Algo falló de nuestro lado.' } } });
    }
    server.signatures.push(body);
    return route.fulfill({ json: { ...base, ...more } });
  });
  await page.goto(path);
  return server;
}
async function draw(page: Page, label: string) {
  const pad = page.getByRole('img', { name: label });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 60, { steps: 4 });
  await page.mouse.up();
}

test('both parties sign on the phone, and trying again does not repeat what arrived', async ({ page }) => {
  const server = await open(page, '/estimaciones/e1/firmar');
  await expect(page.getByRole('region', { name: 'Cliente' }).getByLabel('Nombre de quien firma')).toHaveValue('Juan García');
  await expect(page.getByRole('region', { name: 'Contratista' }).getByLabel('Nombre de quien firma')).toHaveValue('Roberto López');
  await page.getByRole('button', { name: 'Guardar firmas' }).click();
  await expect(page.getByText('Falta firmar.')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await draw(page, 'Firma: cliente');
  await draw(page, 'Firma: contratista');
  server.failsOn = 'contractor';
  await page.getByRole('button', { name: 'Guardar firmas' }).click();
  await expect(page.getByText('Algo falló de nuestro lado.')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar firmas' }).click();
  await expect(page).toHaveURL(/\/estimaciones\/e1$/);
  expect(server.signatures.map(({ party }) => party)).toEqual(['client', 'client', 'contractor']);
  expect(server.signatures[0]).toEqual(server.signatures[1]);
  expect(server.signatures[2]).toMatchObject({ version: 3, signer_name: 'Roberto López' });
});

test('only an admin uploads the paper', async ({ page }) => {
  await open(page, '/estimaciones/e1/firmar');
  await expect(page.getByRole('button', { name: 'Guardar firmas' })).toBeVisible();
  await expect(page.getByText('¿La firmaron en papel?')).toHaveCount(0);
  const server = await open(page, '/estimaciones/e1/firmar', { role: 'admin' });
  await page.getByLabel('Subir documento firmado').setInputFiles({ name: 'firmada.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 firmada') });
  await page.getByRole('button', { name: 'Guardar documento' }).click();
  await expect(page).toHaveURL(/\/estimaciones\/e1$/);
  expect(server.signatures).toEqual([{ version: 3, signed_document_file_id: expect.any(String) }]);
});

test('a paper that was already uploaded is not replaced', async ({ page }) => {
  await open(page, '/estimaciones/e1/firmar', { role: 'admin', more: { signed_pdf_file_id: 'papel-1' } });
  await expect(page.getByRole('region', { name: 'Documento en papel' })).toContainText('Ya se subió el documento firmado. Para cambiarlo, regresa la estimación a borrador.');
  await expect(page.getByLabel('Subir documento firmado')).toHaveCount(0);
});

test('the contractor uses the signature of the profile', async ({ page }) => {
  const server = await open(page, '/estimaciones/e1/firmar', { role: 'admin' });
  await page.getByRole('button', { name: 'Usar mi firma guardada' }).click();
  await expect(page.getByRole('img', { name: 'Tu firma guardada' })).toBeVisible();
  await page.getByRole('button', { name: 'Guardar firmas' }).click();
  await expect(page).toHaveURL(/\/estimaciones\/e1$/);
  expect(server.signatures).toEqual([{ version: 3, party: 'contractor', signer_name: 'Roberto López', signature_file_id: expect.any(String) }]);
});

test('each signature is seen with its name and time', async ({ page }) => {
  await open(page, '/estimaciones/e1', { more: { signatures: [{ party: 'client', signer_name: 'Juan García', signed_at: '2026-01-22T17:00:00Z', signature_file_id: 'firma-1' }] } });
  await expect(page.getByRole('link', { name: 'Firmar' })).toBeVisible();
  await page.getByRole('button', { name: 'Ver firma de Juan García' }).click();
  await expect(page.getByRole('dialog', { name: 'Firma del cliente' }).getByRole('img', { name: 'Firma de Juan García' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
