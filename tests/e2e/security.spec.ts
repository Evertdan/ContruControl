import { expect, test } from '@playwright/test';

const pages = ['/', '/componentes', '/estado'];

test('every response carries the security headers', async ({ request }) => {
  for (const path of [...pages, '/api/health', '/icon.svg', '/no-existe']) {
    const headers = (await request.get(path)).headers();
    expect(headers['strict-transport-security'], path).toMatch(/max-age=\d{8,}; includeSubDomains/);
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    // A link shared with a client carries its key in the address: other sites must not receive it.
    expect(headers['referrer-policy'], path).toBe('same-origin');
  }
});

test('the content policy changes on every visit and does not block the app', async ({ page }) => {
  const problems: string[] = [];
  // Without a database /estado answers 503, and only there that is expected.
  const expected = (text: string, url: string) => text.includes('503') && url.endsWith('/api/system/status');
  page.on('console', (message) => message.type() === 'error' && !expected(message.text(), message.location().url) && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  const nonces = new Set<string | undefined>();
  for (const path of pages) {
    const response = await page.goto(path);
    const policy = response!.headers()['content-security-policy'] ?? '';
    expect(policy, path).toContain("frame-ancestors 'none'");
    nonces.add(/script-src [^;]*'nonce-([^']+)'/.exec(policy)?.[1]);
    await page.waitForLoadState('networkidle');
  }
  expect(nonces.has(undefined)).toBe(false);
  expect(nonces.size).toBe(pages.length);
  expect(problems).toEqual([]);
});

test('a script injected into the page does not run', async ({ page }) => {
  await page.goto('/componentes');
  const result = await page.evaluate(async () => {
    const blocked: string[] = [];
    const both = new Promise<void>((resolve) =>
      document.addEventListener('securitypolicyviolation', (event) => {
        blocked.push(event.effectiveDirective);
        if (blocked.length === 2) resolve();
      }),
    );
    document.body.insertAdjacentHTML('beforeend', '<img src="x" onerror="window.injected = true">');
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
    await Promise.race([both, new Promise((resolve) => setTimeout(resolve, 5000))]);
    return { blocked: blocked.sort(), ran: 'injected' in window };
  });
  expect(result).toEqual({ blocked: ['script-src-attr', 'script-src-elem'], ran: false });
});
