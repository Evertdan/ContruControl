import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('after the first visit, a cheap phone with a slow network opens the app in less than 2 seconds', async ({ page, context }, { project }) => {
  test.skip(project.name === 'desktop', 'It is about phones');
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.close();
  const later = await context.newPage();
  const phone = await context.newCDPSession(later);
  // The slow 3G of the browser tools, and a processor four times slower.
  await phone.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 });
  await phone.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await later.goto('/');
  await expect(later.getByRole('heading', { name: 'ContruControl' })).toBeVisible();
  const painted = await later.evaluate(() => new Promise<number>((resolve) => {
    new PerformanceObserver((list) => resolve(list.getEntries().at(-1)!.startTime)).observe({ type: 'largest-contentful-paint', buffered: true });
  }));
  expect(painted).toBeLessThan(2000);
});
