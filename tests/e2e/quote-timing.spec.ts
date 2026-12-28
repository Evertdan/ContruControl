import { expect, test } from '@playwright/test';

const garcia = { id: '10000000-0000-4000-8000-000000000001', name: 'Familia García', contact_name: 'Juan García', phone: '7715550101', version: 1 };

test('a new quote sends once how long each step took, and nothing that was written', async ({ page, isMobile }) => {
  const timings: { steps: { seconds: number; taps: number }[] }[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'luis', profile: { name: 'Luis' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'manager', project_ids: [], limits: {} } } }));
  await page.route(/\/api\/clients(\?.*)?$/, (route) => route.fulfill({ json: { data: [garcia], next_cursor: null } }));
  await page.route(/\/api\/quote-templates\?/, (route) => route.fulfill({ json: { data: [], next_cursor: null } }));
  await page.route('**/api/settings/organization', (route) => route.fulfill({ json: { tax_rate: '0.16', quote_validity_days: 30 } }));
  await page.route(/\/api\/quotes(\/.*)?$/, (route) => route.fulfill({ status: 201, json: { version: 1, total_cents: 0 } }));
  await page.route('**/api/quote-timings', (route) => { timings.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); });
  await page.goto('/cotizaciones/nueva');
  await page.getByRole('button', { name: /Familia García/ }).click();
  const next = page.getByRole('button', { name: 'Continuar' }).filter({ visible: true });
  if (isMobile) await next.click();
  await page.getByLabel('Nombre de la obra').click();
  if (isMobile) { await next.click(); await next.click(); }
  const save = page.getByRole('button', { name: 'Guardar borrador' }).filter({ visible: true });
  await save.click();
  await expect(page.getByText(/Guardamos el borrador/)).toBeVisible();
  await expect.poll(() => timings.length).toBe(1);
  await save.click();
  await expect(page.getByText(/Guardamos el borrador/)).toBeVisible();
  expect(timings).toHaveLength(1);
  expect(Object.keys(timings[0]!)).toEqual(['steps']);
  const taps = timings[0]!.steps.map(({ taps }) => taps);
  expect(taps).toHaveLength(4);
  expect(taps[0]).toBeGreaterThan(0);
  expect(taps[1]).toBeGreaterThan(0);
  expect(JSON.stringify(timings)).not.toContain('García');
});
