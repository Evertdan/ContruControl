import { expect, test, type Page } from '@playwright/test';
import { legible } from './legible';

const quote = {
  folio: 'COT-2026-0025', company: { name: 'Constructora López', phone: '7715550100', logo_url: null }, client_name: 'Familia García', project_name: 'Casa residencial García',
  issued_on: '2026-01-27', expires_on: '2026-02-26', status: 'sent', rounding_cents: 0, subtotal_cents: 53_125_000, tax_rate: '0.16', tax_cents: 8_500_000, total_cents: 61_625_000,
  payment_terms: '50 % de anticipo y 50 % al finalizar', notes: null, items: [{ name: 'Impermeabilización', unit: 'm²', quantity: '240', unit_price_cents: 52_500, total_cents: 12_600_000 }],
};
const places = ['/', '/terminos', '/crear-cuenta', '/estado', '/componentes', '/componentes/navegacion', '/ajustes/permisos', '/cotizacion/empresa.secreto'];
const open = async (page: Page, place: string) => {
  await page.route('**/api/public/quotes/*', (route) => route.fulfill({ json: quote }));
  await page.goto(place);
  await expect(page.locator('h1:visible').first()).toBeVisible();
};
for (const place of places) {
  test(`${place} is read in the sun, touched with gloves and used with the keyboard`, async ({ page }) => {
    await open(page, place);
    expect(await legible(page)).toEqual([]);
  });
}

test('a full table splits no amount and no word on a desktop', async ({ page }, { project }) => {
  test.skip(project.name !== 'desktop', 'On a phone each row is a card');
  await open(page, '/componentes');
  const split = await page.evaluate(() => {
    const row = ['Remodelación López', 'Sin presupuesto', '17%', '$260,000.00', '−$1,152,000.00', 'Desfasada'];
    const cells = row.map((text, i) => `<td ${i === 3 || i === 4 ? 'data-numeric="true"' : ''}>${i === 5 ? `<span class="cc-badge">${text}</span>` : text}</td>`).join('');
    document.body.innerHTML = `<h1>Obras</h1><div style="width: 42rem"><table class="cc-table"><tbody><tr>${cells}</tr></tbody></table></div>`;
    return [...document.querySelectorAll('td')].flatMap((cell) => {
      const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode()!;
      return [...text.textContent!.matchAll(/\S+/g)].filter(({ 0: word, index }) => {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1;
      }).map(([word]) => word);
    });
  });
  expect(split).toEqual([]);
});
