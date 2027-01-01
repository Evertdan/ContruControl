import { type BrowserContext, expect, type Page, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });
test.beforeEach(({}, { project }) => test.skip(project.name === 'desktop', 'It is about phones'));

/** Opens the app again on a phone with the slow 3G of the browser tools, and a processor four times slower. */
async function comeBack(page: Page, context: BrowserContext): Promise<Page> {
  await page.close();
  const later = await context.newPage();
  const phone = await context.newCDPSession(later);
  await phone.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 });
  await phone.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  return later;
}

test('after the first visit, a cheap phone with a slow network opens the app in less than 2 seconds', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  const later = await comeBack(page, context);
  await later.goto('/');
  await expect(later.getByRole('heading', { name: 'ContruControl' })).toBeVisible();
  const painted = await later.evaluate(() => new Promise<number>((resolve) => {
    new PerformanceObserver((list) => resolve(list.getEntries().at(-1)!.startTime)).observe({ type: 'largest-contentful-paint', buffered: true });
  }));
  expect(painted).toBeLessThan(2000);
});

test('with a session, the same phone shows the amounts of the start in less than 2 seconds, in the median of five visits', async ({ page, context }) => {
  const flow = { from: '2026-01-01', to: '2026-01-31', cash_in_cents: 485_000_00, cash_in_count: 4, cash_out_cents: 312_000_00, cash_out_count: 38, flow_cents: 173_000_00 };
  const owed = { total_cents: 0, overdue_cents: 0, next_due_date: null };
  const answers = {
    me: { user_id: 'ana', profile: { name: 'Roberto' }, organization: { id: 'one', name: 'Constructora López', role: 'admin', timezone: 'America/Mexico_City', project_ids: [], limits: {} } },
    dashboard: {
      user_id: 'ana', organization_id: 'one', generated_at: '2026-01-28T17:32:00Z', today: '2026-01-28', money: { current: flow, previous: flow, receivable: owed, payable: owed }, projects: { count: 0, latest: [] },
      people: { site: 23, office: 4, payroll_to_pay_cents: 0 }, equipment: { available: 3, in_use: 8, in_transit: 0, rented: 0, in_repair: 1 }, attention: { count: 0, items: [] },
    },
  };
  // The browser does not slow down what a test answers, so each answer waits for the latency by itself.
  for (const [name, json] of Object.entries(answers)) await context.route(`**/api/${name}`, async (route) => { await new Promise((resolve) => setTimeout(resolve, 400)); await route.fulfill({ json }); });
  await page.goto('/inicio');
  await expect(page.getByText('$173,000.00')).toBeVisible();
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match('/inicio')))).toBe(true);
  const times: number[] = [];
  let last = page;
  for (let visit = 0; visit < 5; visit += 1) {
    last = await comeBack(last, context);
    // The page itself says when the amount appears: a test that looks for it uses the processor of the phone.
    let arrive: (at: number) => void = () => {};
    const shown = new Promise<number>((resolve) => { arrive = resolve; });
    await last.exposeFunction('sayShown', (at: number) => arrive(at));
    await last.addInitScript(() => {
      const look = () => {
        if (!document.querySelector('main')?.textContent.includes('$173,000.00')) return void requestAnimationFrame(look);
        void (window as unknown as { sayShown: (at: number) => void }).sayShown(performance.now());
      };
      look();
    });
    await last.goto('/inicio');
    times.push(Math.round(await shown));
  }
  const median = times.toSorted((one, other) => one - other)[2]!;
  console.log(`Start on the slow phone: ${times.join(', ')} ms; median ${median} ms`);
  expect(median).toBeLessThan(2000);
});
