// Opens the deployed app on the Android phone and on a desktop browser, checks
// that every page answers without errors, and saves one screenshot of each.
// Called by infra/lab/check.sh, which prepares the connections.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { _android, chromium } from '@playwright/test';

const { ADB_PORT, DESKTOP_WS, LAB_HOST, OUT } = process.env;
const paths = process.argv.slice(2);
const name = (path) => path.replaceAll(/\W+/g, '-').replaceAll(/^-|-$/g, '') || 'inicio';
const failures = [];

async function visit(page, url, label) {
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  const response = await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
  if (!response?.ok()) problems.push(`HTTP ${response?.status()}`);
  if (!(await page.locator('h1').first().isVisible())) problems.push('sin título visible');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (wide > 0) problems.push(`se desborda ${wide} px a lo ancho`);
  for (const problem of problems) failures.push(`${label}: ${problem}`);
  console.log(`${problems.length ? 'FALLA' : 'ok'}  ${label}`);
}

// The screenshot shows the whole phone: nothing else may be in front of the app.
async function chromeInFront(device) {
  for (let i = 0; i < 30; i += 1) {
    const focus = String(await device.shell('dumpsys window | grep mCurrentFocus'));
    if (focus.includes('com.android.chrome')) return true;
    await setTimeout(1000);
  }
  return false;
}

const [device] = await _android.devices({ port: Number(ADB_PORT) });
if (!device) throw new Error('El teléfono de pruebas no está disponible.');
const phone = await device.launchBrowser({ args: ['--ignore-certificate-errors'] });
for (const path of paths) {
  const page = await phone.newPage();
  await visit(page, `https://contrucontrol.test${path}`, `android ${path}`);
  if (!(await chromeInFront(device))) failures.push(`android ${path}: otra ventana tapa la app`);
  writeFileSync(join(OUT, `android-${name(path)}.png`), await device.screenshot());
  await page.close();
}
await phone.close();
await device.close();

const browser = await chromium.connect(DESKTOP_WS);
const desktop = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 }, locale: 'es-MX' });
for (const path of paths) {
  const page = await desktop.newPage();
  await visit(page, `https://${LAB_HOST}${path}`, `escritorio ${path}`);
  await page.screenshot({ path: join(OUT, `escritorio-${name(path)}.png`) });
}
await browser.close();

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
