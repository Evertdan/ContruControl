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
const MAX_STRETCHES = 12;
const BLANK_BYTES = 50_000; // an empty page weighs 44 KB; the shortest real one, 60 KB

async function visit(page, url, label) {
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  const response = await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
  if (!response?.ok()) problems.push(`HTTP ${response?.status()}`);
  // The page can answer before its content replaces the loading state, which also has a title.
  const isLoaded = await page.waitForFunction(() => !document.querySelector('.cc-skeleton, .cc-loading'), null, { timeout: 30_000 }).then(() => true, () => false);
  if (!isLoaded) problems.push('se quedó cargando');
  if ((await page.locator('h1').filter({ visible: true }).count()) !== 1) problems.push('debe tener un título visible');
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

// Scrolls the real screen from top to bottom: one image per stretch.
async function photographPhone(device, page, path) {
  const stretches = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight / window.innerHeight));
  if (stretches > MAX_STRETCHES) failures.push(`android ${path}: mide ${stretches} pantallas; el máximo es ${MAX_STRETCHES}`);
  await page.evaluate(() => document.getAnimations().forEach((animation) => animation.pause()));
  let previous = Buffer.alloc(0);
  for (let i = 0; i < Math.min(stretches, MAX_STRETCHES); i += 1) {
    await page.evaluate((index) => window.scrollTo({ top: index * window.innerHeight, behavior: 'instant' }), i);
    await painted(page);
    const image = await steadyScreen(device, previous);
    if (!image) failures.push(`android ${path}: la pantalla no mostró el tramo ${i + 1}`);
    else if (image.length < BLANK_BYTES) failures.push(`android ${path}: la captura ${i + 1} salió en blanco`);
    if (image) writeFileSync(join(OUT, `android-${name(path)}${i ? `-${i + 1}` : ''}.png`), image);
    previous = image ?? previous;
  }
}

// The emulator draws late: wait until the screen stops changing and is not the previous stretch.
async function steadyScreen(device, previous) {
  let last = await device.screenshot();
  for (let i = 0; i < 15; i += 1) {
    await setTimeout(700);
    const image = await device.screenshot();
    if (image.equals(last) && !image.equals(previous)) return image;
    last = image;
  }
  return null;
}

// The real test of guide 06: the phone has no signal and the app opens again.
async function openInAirplaneMode(device, page) {
  const problem = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => null), new Promise((resolve) => setTimeout(() => resolve('no se preparó'), 30_000))]));
  if (problem) return void failures.push(`android modo avión: ${problem}`);
  await device.shell('cmd connectivity airplane-mode enable');
  try {
    await setTimeout(3000);
    const online = await page.evaluate(() => fetch('/api/health', { cache: 'no-store' }).then(() => true, () => false));
    if (online) failures.push('android modo avión: el teléfono todavía tenía red');
    await page.goto('about:blank');
    await page.goto('https://contrucontrol.test/', { waitUntil: 'load', timeout: 60_000 });
    if (!(await page.locator('h1 img').evaluate((image) => image.complete && image.naturalWidth > 0))) failures.push('android modo avión: la app no abrió completa');
    await painted(page);
    const image = await steadyScreen(device, Buffer.alloc(0));
    if (image) writeFileSync(join(OUT, 'android-modo-avion.png'), image);
    else failures.push('android modo avión: la pantalla no se detuvo');
    if (!failures.some((failure) => failure.startsWith('android modo avión'))) console.log('ok  android modo avión');
  } catch (error) {
    failures.push(`android modo avión: ${error.message}`);
  } finally {
    await device.shell('cmd connectivity airplane-mode disable');
    await setTimeout(5000);
  }
}

// Loaded is not painted: wait for the fonts, two frames and the screen of the phone.
async function painted(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await setTimeout(1000);
}

const [device] = await _android.devices({ port: Number(ADB_PORT) });
if (!device) throw new Error('El teléfono de pruebas no está disponible.');
const phone = await device.launchBrowser({ args: ['--ignore-certificate-errors'] });
for (const path of paths) {
  const page = await phone.newPage();
  await visit(page, `https://contrucontrol.test${path}`, `android ${path}`);
  if (!(await chromeInFront(device))) failures.push(`android ${path}: otra ventana tapa la app`);
  await photographPhone(device, page, path);
  if (path === '/') await openInAirplaneMode(device, page);
  await page.close();
}
await phone.close();
await device.close();

const browser = await chromium.connect(DESKTOP_WS);
const desktop = await browser.newContext({
  // The browser fetches the service worker by itself, without accepting the local certificate. The phone tests it.
  serviceWorkers: 'block',
  ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 }, locale: 'es-MX' });
for (const path of paths) {
  const page = await desktop.newPage();
  await visit(page, `https://${LAB_HOST}${path}`, `escritorio ${path}`);
  await painted(page);
  await page.screenshot({ path: join(OUT, `escritorio-${name(path)}.png`), fullPage: true });
}
await browser.close();

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
