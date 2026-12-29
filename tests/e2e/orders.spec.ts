import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const order = { id: 'o1', folio: 'PED-2026-0047' as string | null, status: 'pending_approval', supplier: 'Concretos Hidalgo', place_name: 'Casa García', required_date: '2026-02-02' as string | null, total_cents: 44_080_00 };
const draft = { ...order, id: 'o2', folio: null, status: 'draft', supplier: 'Ferretería López', place_name: 'Bodega Norte', required_date: null, total_cents: 8_700_00 };
const seen = (page: Page, text: string) => page.getByText(text).filter({ visible: true }).first();
const violations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id);

async function open(page: Page, path: string, { role = 'manager', orders = [order, draft], project = 'active' } = {}) {
  const asked: string[] = [];
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role, project_ids: ['p1'], limits: {} } } }));
  await page.route('**/api/projects/p1', (route) => route.fulfill({ json: { id: 'p1', name: 'Casa García', status: project } }));
  await page.route('**/api/purchase-orders?*', (route) => {
    const { search, searchParams } = new URL(route.request().url());
    asked.push(search);
    return route.fulfill({ json: { data: searchParams.get('q') === 'nadie' ? [] : orders, next_cursor: null, counts: { pending_approval: 1, to_receive: 2 } } });
  });
  await page.goto(path);
  return asked;
}

test('the list says where each order goes and how it is, and is filtered', async ({ page, isMobile }) => {
  const asked = await open(page, '/pedidos');
  await expect(seen(page, '2 por recibir · 1 por autorizar')).toBeVisible();
  if (isMobile) await expect(seen(page, 'Concretos Hidalgo · Casa García · 2 feb')).toBeVisible();
  for (const text of ['PED-2026-0047', 'Sin folio', 'Bodega Norte', '$44,080.00', 'Por autorizar']) await expect(seen(page, text)).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Por recibir (2)' }).click();
  await expect.poll(() => asked.at(-1)).toBe('?status=to_receive');
  await page.getByLabel('Buscar por folio o proveedor').fill('nadie');
  await expect(page.getByText('Ningún pedido coincide')).toBeVisible();
  expect(asked.at(-1)).toBe('?q=nadie&status=to_receive');
});

test('a project shows its own, and one that is stopped does not order', async ({ page }) => {
  const asked = await open(page, '/proyectos/p1/pedidos');
  await expect(page.getByRole('link', { name: 'Pedidos', exact: true }).and(page.locator('[aria-current=page]')).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nuevo pedido' })).toHaveAttribute('href', '/pedidos/nuevo?obra=p1');
  expect(asked).toContain('?project_id=p1');
  await open(page, '/proyectos/p1/pedidos', { project: 'suspended' });
  await expect(seen(page, 'PED-2026-0047')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nuevo pedido' })).toHaveCount(0);
});

test('without orders it says what they are for, and an accountant only reads', async ({ page }) => {
  await open(page, '/pedidos', { role: 'accountant', orders: [] });
  await expect(page.getByText('Aún no hay pedidos')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nuevo pedido' })).toHaveCount(0);
});
