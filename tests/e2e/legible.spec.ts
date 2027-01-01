import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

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
/** What goes out of the screen, or is cut inside its box. */
const lost = (page: Page) => page.evaluate(() => {
  const width = document.documentElement.clientWidth;
  return [...document.querySelectorAll<HTMLElement>('body *')].filter((one) => {
    const { overflowX } = getComputedStyle(one);
    const box = one.getBoundingClientRect();
    if (box.width <= 1 || !one.checkVisibility() || one.closest('.cc-scroll')) return false;
    return (box.right > width + 1 && box.left < width) || (['hidden', 'clip'].includes(overflowX) && one.textContent && one.scrollWidth > one.clientWidth + 1);
  }).map((one) => `${one.tagName}.${one.className}: ${one.textContent?.slice(0, 40)}`).slice(0, 5);
});

for (const place of places) {
  test(`${place} follows WCAG 2.2 AA`, async ({ page }) => {
    await open(page, place);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((one) => `${one.id}: ${one.nodes[0]?.html}`)).toEqual([]);
  });

  test(`${place} loses nothing with the text at 200 %`, async ({ page }) => {
    await open(page, place);
    await page.evaluate(() => {
      const sizes = [...document.querySelectorAll<HTMLElement>('body, body *')].map((one) => [one, parseFloat(getComputedStyle(one).fontSize)] as const);
      for (const [one, size] of sizes) one.style.fontSize = `${size * 2}px`;
    });
    expect(await lost(page)).toEqual([]);
  });

  test(`${place} is used whole with the keyboard, and the focus is always seen`, async ({ page }) => {
    await open(page, place);
    const count = await page.locator('a[href]:visible, button:visible:enabled, input:visible:enabled, select:visible:enabled, textarea:visible:enabled').count();
    const reached = new Set<string>();
    for (let i = 0; i < count + 5; i += 1) {
      await page.keyboard.press('Tab');
      const now = await page.evaluate(() => {
        const one = document.activeElement as HTMLElement;
        if (one === document.body) return undefined;
        one.dataset.reached ??= String(document.querySelectorAll('[data-reached]').length);
        const { outlineStyle, outlineWidth, opacity } = getComputedStyle(one);
        const { top, bottom } = one.getBoundingClientRect();
        return { id: one.dataset.reached, what: one.outerHTML.slice(0, 80), isSeen: outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2 && opacity !== '0' && bottom > 0 && top < innerHeight };
      });
      if (!now) continue;
      expect(now).toMatchObject({ isSeen: true });
      reached.add(now.id);
    }
    // The options of one group are a single stop: the arrows move inside.
    const grouped = await page.evaluate(() => { const all = [...document.querySelectorAll<HTMLInputElement>('input[type=radio]')]; return all.length - new Set(all.map(({ name }) => name)).size; });
    expect(reached.size).toBeGreaterThanOrEqual(count - grouped);
  });

  test(`${place} is touched with gloves`, async ({ page }, { project }) => {
    test.skip(project.name === 'desktop', 'It is about phones');
    await open(page, place);
    const small = await page.locator('button:visible, a[href]:visible, input:visible, select:visible').evaluateAll((all) => all.filter((one) => {
      // Guide 09: 48 px. A link inside a sentence, and an input whose label is touched too, are measured by what is around.
      const target = one.closest('label') ?? one;
      const { width, height } = target.getBoundingClientRect();
      return !one.closest('p') && Math.min(width, height) < 48;
    }).map((one) => `${one.outerHTML.slice(0, 80)} ${Math.round(one.getBoundingClientRect().height)}`));
    expect(small).toEqual([]);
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
