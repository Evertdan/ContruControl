import { expect, type Page, test } from '@playwright/test';
import { legible } from './legible';

const none = { data: [], has_more: false };
const garcia = {
  projects: { data: [{ id: 'p1', name: 'Casa García', client_name: 'Familia García', status: 'active', physical_progress: '0.384' }, { id: 'p2', name: 'Barda García', client_name: 'Familia García', status: 'active' }], has_more: false }, clients: { data: [{ id: 'c1', name: 'Familia García', phone: '7715550101' }], has_more: true },
  quotes: { data: [{ id: 'q1', folio: 'COT-2026-0025', project_name: 'Casa residencial', client_name: 'Familia García', status: 'sent', total_cents: 616_250_00 }], has_more: false },
  estimates: { data: [{ id: 'e1', folio: 'EST-2026-0003', project_name: 'Casa García', status: 'approved', is_overdue: false }], has_more: false }, orders: none, suppliers: none,
};

async function open(page: Page) {
  const asked: string[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [], limits: {} } } }));
  await page.route('**/api/search?*', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q')!;
    asked.push(q);
    return route.fulfill({ json: q === 'garcía' ? garcia : q === 'casa' ? { ...garcia, clients: { ...garcia.clients, has_more: false } } : { projects: none, clients: none, quotes: none, estimates: none, orders: none, suppliers: none } });
  });
  await page.goto('/buscar');
  return asked;
}

test('one search finds projects, clients and documents, and each one opens', async ({ page }) => {
  const asked = await open(page);
  await page.getByRole('searchbox').fill('garcía');
  await expect(page.getByRole('link', { name: /EST-2026-0003/ })).toHaveAttribute('href', '/estimaciones/e1');
  await expect(page.getByRole('link', { name: /COT-2026-0025/ })).toContainText('$616,250.00');
  await expect(page.getByText('Hay más. Escribe algo más preciso para encontrarlo.')).toHaveCount(1);
  expect(await legible(page)).toEqual([]);
  await page.getByRole('button', { name: 'Obras', exact: true }).click();
  await expect(page.getByRole('link', { name: /Casa García/ })).toHaveAttribute('href', '/proyectos/p1');
  await expect(page.getByRole('link', { name: /EST-2026-0003/ })).toHaveCount(0);
  expect(asked).toEqual(['garcía']);
});

test('without results it says what to try, and one letter is not searched', async ({ page }) => {
  const asked = await open(page);
  const field = page.getByRole('searchbox');
  await field.fill('zzz');
  await expect(page.getByText('Revisa cómo está escrito o busca por folio.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sin resultados' })).toBeVisible();
  await expect(page.locator('.cc-panel__icon svg')).toBeVisible();
  expect(await legible(page)).toEqual([]);
  await field.fill('z');
  await expect(page.getByText('Sin resultados')).toHaveCount(0);
  expect(asked).toEqual(['zzz']);
});

test('a desktop says what was searched, and how many there are only when all came', async ({ page, isMobile }) => {
  await open(page);
  await page.getByRole('searchbox').fill('garcía');
  const heading = page.getByRole('heading', { name: 'Resultados de “garcía”' });
  await expect(page.getByRole('link', { name: /EST-2026-0003/ })).toBeVisible();
  await expect(heading).toHaveCount(isMobile ? 0 : 1);
  await expect(page.getByText(/^\d+ resultados?$/)).toHaveCount(0);
  await page.getByRole('searchbox').fill('casa');
  await expect(page.getByText('5 resultados')).toBeVisible({ visible: !isMobile });
});

test('each result has its icon or initials, a chevron and an amount of normal size', async ({ page, isMobile }) => {
  await open(page);
  await page.getByRole('searchbox', { name: 'Buscar en todo' }).fill('garcía');
  const quote = page.getByRole('link', { name: /COT-2026-0025/ });
  await expect(quote.locator(':scope > svg')).toHaveCount(2);
  await expect(quote).toContainText(isMobile ? 'Casa residencial' : 'Cotización · Casa residencial');
  await expect(quote.getByText('Cotización ·')).toHaveCount(isMobile ? 0 : 1);
  const client = page.getByRole('link', { name: /771 555 0101/ });
  await expect(client.locator('.cc-avatar')).toHaveText('FG');
  await expect(client.locator(':scope > svg')).toHaveCount(1);
  // How much is done, as designed; whoever does not see it finds the client.
  await expect(page.getByRole('link', { name: /^Casa García.*Obra · 38% ejecutado/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Barda García.*Obra · Familia García/ })).toBeVisible();
  await expect(page.locator('.cc-amount')).toHaveCount(0);
  // A phone has a card for each kind; a desktop has one list.
  await expect(page.getByRole('heading', { name: 'Documentos' })).toHaveCount(isMobile ? 1 : 0);
  await expect(page.locator('.cc-hits')).toHaveCount(isMobile ? 3 : 1);
});

test('after too many searches it says to wait, not that something failed', async ({ page }) => {
  await open(page);
  await page.route('**/api/search?*', (route) => route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED', message: 'Demasiados intentos.' } } }));
  await page.getByRole('searchbox').fill('garcía');
  await expect(page.getByText('Hiciste muchas consultas seguidas. Espera unos minutos e intenta de nuevo.')).toBeVisible();
  await expect(page.getByText('Algo falló de nuestro lado.')).toHaveCount(0);
});

test('an estimate that is late says so, as in its list', async ({ page }) => {
  await open(page);
  const late = { ...garcia, estimates: { ...garcia.estimates, data: garcia.estimates.data.map((one) => ({ ...one, is_overdue: true })) } };
  await page.route('**/api/search?*', (route) => route.fulfill({ json: late }));
  await page.getByRole('searchbox').fill('garcía');
  const found = page.getByRole('link', { name: /EST-2026-0003/ });
  await expect(found).toContainText('Vencida');
  await expect(found).not.toContainText('Por cobrar');
});
