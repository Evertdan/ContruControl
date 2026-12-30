import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import PDFDocument from 'pdfkit';
import { extractText } from 'unpdf';

function twoPages(): Promise<Buffer> {
  const document = new PDFDocument({ size: 'LETTER' });
  const parts: Buffer[] = [];
  document.on('data', (part: Buffer) => parts.push(part));
  document.fontSize(40).text('Primera').rect(72, 200, 400, 200).fill('#222a32');
  document.addPage().text('Segunda');
  document.end();
  return new Promise((resolve) => document.on('end', () => resolve(Buffer.concat(parts))));
}

/** Opens the preview of the report of a project, whose file is `body`. */
async function preview(page: Page, body: Buffer) {
  const downloads = { count: 0 };
  await page.addInitScript(() => {
    const seen = { shared: [] as string[], blocked: [] as string[], refuse: false };
    Object.assign(window, { seen, print: () => {} });
    Object.assign(navigator, { canShare: () => true, share: async ({ files }: { files: File[] }) => { if (seen.refuse) throw new Error('no'); seen.shared.push(`${files[0]!.name} ${files[0]!.size}`); } });
    document.addEventListener('securitypolicyviolation', (event) => seen.blocked.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.route('**/api/me', (route) => route.fulfill({ json: { user_id: 'ana', profile: { name: 'Ana' }, organization: { id: 'a', name: 'Constructora de Prueba', role: 'admin', project_ids: [], limits: {} } } }));
  await page.route('**/api/projects?*', (route) => route.fulfill({ json: { data: [{ id: 'p1', name: 'Casa García' }], next_cursor: null } }));
  await page.route('**/api/reports', (route) => route.fulfill({ json: { url: '/listo.pdf' } }));
  await page.route('**/listo.pdf', (route) => { downloads.count += 1; return route.fulfill({ contentType: 'application/pdf', body }); });
  await page.goto('/reportes/obra');
  await page.getByLabel('Obra', { exact: true }).selectOption('Casa García');
  // The preview has its own «Compartir»: this is the one of the form.
  const opener = page.locator('button[form="project-report"]').filter({ hasText: 'Compartir', visible: true });
  await opener.click();
  return { opener, downloads, view: page.getByRole('dialog', { name: 'Reporte de Casa García' }) };
}
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: { shared: string[]; blocked: string[] } }).seen);
/** How many pixels of a drawn page are dark: a blank or missing drawing has none. */
const ink = (canvas: HTMLCanvasElement) => (canvas.width ? canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.filter((value, at) => at % 4 === 0 && value < 100).length : 0);

test('the document itself is shown, and then shared, downloaded or printed', async ({ page, isMobile }) => {
  const body = await twoPages();
  const { view, opener, downloads } = await preview(page, body);
  await expect(view.getByText('Vista previa del PDF')).toBeVisible();
  await expect(view.getByRole('img')).toHaveCount(2);
  const first = view.getByRole('img', { name: 'Página 1 de 2' });
  await expect.poll(() => first.evaluate(ink)).toBeGreaterThan(1000);
  await view.getByRole('img', { name: 'Página 2 de 2' }).scrollIntoViewIfNeeded();
  await expect.poll(() => view.getByRole('img', { name: 'Página 2 de 2' }).evaluate(ink)).toBeGreaterThan(20);
  await expect(view.getByRole('link', { name: 'Descargar' })).toHaveAttribute('href', '/listo.pdf');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await view.getByRole('img', { name: 'Página 1 de 2' }).scrollIntoViewIfNeeded();
  // Icon and label of every action stay in one line.
  for (const action of [view.getByRole('link', { name: 'Descargar' }), view.getByRole('button', { name: isMobile ? 'Compartir' : 'Imprimir' })]) expect((await action.boundingBox())!.height).toBeLessThan(60);
  if (isMobile) {
    await expect(view.getByRole('button', { name: 'Imprimir' })).toBeHidden();
    await view.getByRole('button', { name: 'Compartir' }).click();
    expect((await seen(page)).shared).toEqual([`Reporte de Casa García.pdf ${body.length}`]);
    await page.evaluate(() => { (window as unknown as { seen: { refuse: boolean } }).seen.refuse = true; });
    await view.getByRole('button', { name: 'Compartir' }).click();
    await expect(view.getByText(/No pudimos abrir el menú/)).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    expect(await view.evaluate((dialog) => [...dialog.querySelectorAll('*'), dialog].filter((item) => item.getBoundingClientRect().right > 321 && !item.closest('svg')).length)).toBe(0);
  } else {
    await expect(view.getByRole('button', { name: 'Compartir' })).toBeHidden();
    await view.getByRole('button', { name: 'Imprimir' }).click();
    await expect(page.locator('.cc-print canvas')).toHaveCount(2);
    // The paper has the two pages of the document and nothing of the screen.
    const paper = await extractText(new Uint8Array(await page.pdf()));
    expect([paper.totalPages, paper.text.join('').trim()]).toEqual([2, '']);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.cc-print')).toHaveCount(0);
  }
  expect((await seen(page)).blocked).toEqual([]);
  expect(downloads.count).toBe(1);
  await page.keyboard.press('Escape');
  await expect(view).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('a file that cannot be drawn is still downloaded, and going back returns the focus', async ({ page }) => {
  const { view, opener } = await preview(page, Buffer.from('%PDF-1.7'));
  await expect(view.getByText('No pudimos mostrar la vista previa.')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Imprimir' })).toHaveCount(0);
  const file = page.waitForEvent('download');
  await view.getByRole('link', { name: 'Descargar' }).evaluate((link) => { link.setAttribute('download', 'reporte.pdf'); (link as HTMLAnchorElement).click(); });
  expect((await file).suggestedFilename()).toBe('reporte.pdf');
  await view.getByRole('button', { name: 'Volver' }).click();
  await expect(view).toHaveCount(0);
  await expect(opener).toBeFocused();
});
