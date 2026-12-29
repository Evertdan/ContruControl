import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const notice = (id: string, more = {}) => ({ id, type: 'projects', severity: 'critical', title: 'Cimentación excede su presupuesto', body: 'Casa García · $3,500.00 arriba', entity_type: 'budget_category', entity_id: 'c1', project_id: 'p1', is_read: false, created_at: '2026-01-27T16:00:00.123456Z', ...more });
const all = [
  notice('n1'),
  notice('n2', { type: 'attendance', severity: 'warning', title: 'Falta pasar lista', body: 'Bodega Norte', entity_type: 'project', entity_id: 'p2', project_id: null }),
  notice('n3', { type: 'approvals', severity: 'info', title: 'Cotización aceptada', body: 'COT-2026-0021', entity_type: 'quote', entity_id: 'q1', project_id: null, is_read: true, created_at: '2026-01-26T16:00:00.000001Z' }),
];

test('the notices are read one by one or all at once, and the bell counts them', async ({ page, isMobile }) => {
  let unread = 2;
  const sent: { path: string; body: unknown }[] = [];
  await page.clock.setFixedTime(new Date('2026-01-27T18:00:00Z'));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [], limits: {} } } }));
  await page.route(/\/api\/notifications/, (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (route.request().method() === 'POST') {
      sent.push({ path: pathname, body: route.request().postDataJSON() });
      unread = pathname.endsWith('/n1/read') ? 1 : 0;
      return route.fulfill({ json: { unread } });
    }
    return route.fulfill({ json: { data: searchParams.get('view') === 'to_approve' ? [] : unread ? all : all.map((one) => ({ ...one, is_read: true })), next_cursor: null, unread } });
  });
  await page.goto('/avisos');
  await expect(page.getByRole('link', { name: 'Avisos, 2 sin leer' })).toBeVisible();
  // On a desktop, a notice also says what there is to do, when the design names it.
  await expect(page.getByRole('region', { name: 'Hoy' }).getByRole('link')).toHaveCount(isMobile ? 2 : 3);
  // Each one opens with its icon, coloured by severity, which a screen reader also hears.
  for (const [name, tone, severity] of [[/Cimentación excede/, 'error', 'Crítico'], [/Falta pasar lista/, 'warning', 'Advertencia'], [/Cotización aceptada/, 'info', 'Aviso']] as const) {
    const row = page.getByRole('link', { name });
    await expect(row.locator(`.cc-list__icon.cc-tone--${tone} svg`)).toBeVisible();
    await expect(row).toHaveAccessibleName(new RegExp(`^${severity} `));
  }
  await expect(page.getByText('Sin leer', { exact: true })).toHaveCount(2);
  if (isMobile) {
    const bell = (await page.getByRole('link', { name: 'Avisos, 2 sin leer' }).boundingBox())!;
    expect(Math.round(bell.x + bell.width)).toBe(page.viewportSize()!.width - 12);
  }
  const actions = [page.getByRole('link', { name: 'Ver obra' }), page.getByRole('link', { name: 'Ver cotización' })];
  if (isMobile) for (const one of actions) await expect(one).toBeHidden();
  else {
    await expect(actions[0]!).toHaveAttribute('href', '/proyectos/p1/presupuesto/c1');
    await expect(actions[1]!).toHaveAttribute('href', '/cotizaciones/q1');
  }
  await expect(page.getByRole('region', { name: 'Ayer' }).getByRole('link', { name: /Cotización aceptada/ })).toHaveAttribute('href', '/cotizaciones/q1');
  await expect(page.getByRole('link', { name: /Falta pasar lista/ })).toHaveAttribute('href', '/personal/lista?obra=p2');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await page.getByRole('button', { name: 'Por autorizar' }).click();
  await expect(page.getByText('No hay avisos de este tipo')).toBeVisible();
  await page.getByRole('button', { name: 'Todos' }).click();
  await page.getByRole('link', { name: /Cimentación excede/ }).click();
  await expect(page).toHaveURL('/proyectos/p1/presupuesto/c1');
  await expect.poll(() => sent.map(({ path }) => path)).toEqual(['/api/notifications/n1/read']);
  await page.goto('/avisos');
  await expect(page.getByRole('link', { name: 'Configurar' })).toHaveCount(1);
  if (!isMobile) for (const one of [page.getByRole('link', { name: 'Configurar' }), page.getByRole('button', { name: 'Marcar como leídos' })]) await expect(page.locator('.cc-shell__title').locator(one)).toBeVisible();
  await page.getByRole('button', { name: 'Marcar como leídos' }).click();
  await expect(page.getByText('Todo leído').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Avisos', exact: true })).toBeVisible();
  expect(sent.at(-1)).toEqual({ path: '/api/notifications/read', body: { until: '2026-01-27T16:00:00.123456Z' } });
});
