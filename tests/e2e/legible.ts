import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

/* What guide 09 and WCAG 2.2 AA ask of a screen as it is now, with the sheet that is open. Each check says what is wrong. */

/** What the checks share inside the page: the screen or the sheet over it, and how colors compare. */
const kit = () => {
  type Color = [number, number, number, number];
  const root = () => [...document.querySelectorAll<HTMLElement>('dialog:modal')].at(-1) ?? document.body;
  const parse = (text: string): Color => { const [r = 0, g = 0, b = 0, a = 1] = (text.match(/[\d.]+/g) ?? []).map(Number); return [r, g, b, a]; };
  const light = (color: Color) => { const [r, g, b] = color.map((one) => { const part = one / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; }) as Color; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (one: Color, other: Color) => { const [dark, clear] = [light(one), light(other)].sort((a, b) => a - b) as [number, number]; return (clear + 0.05) / (dark + 0.05); };
  /** The first color that is painted, from the top down. */
  const painted = (layers: Element[]): Color => {
    let seen: Color = [255, 255, 255, 1];
    for (const layer of layers.toReversed()) { const [r, g, b, a] = parse(getComputedStyle(layer).backgroundColor); seen = [r * a + seen[0] * (1 - a), g * a + seen[1] * (1 - a), b * a + seen[2] * (1 - a), 1]; }
    return seen;
  };
  const behind = (one: Element) => { const layers = []; for (let up: Element | null = one; up; up = up.parentElement) layers.push(up); return painted(layers); };
  const nameOf = (one: Element) => `${one.tagName.toLowerCase()} «${(one.getAttribute('aria-label') ?? one.textContent?.trim() ?? '').slice(0, 40) || one.outerHTML.slice(0, 80)}»`;
  const isShown = (one: Element) => one.checkVisibility() && one.getBoundingClientRect().right > 0;
  const controls = () => [...root().querySelectorAll<HTMLElement>('a[href], button:enabled, input:enabled, select:enabled, textarea:enabled, summary')].filter(isShown);
  /** What is pressed: the label too, the whole card of a link that covers it, or what a link adds around its text. */
  const target = (one: HTMLElement) => {
    const labels = (one as HTMLInputElement).labels;
    if (labels?.length && !one.matches('.cc-control')) return { one: labels[0]! as HTMLElement, box: labels[0]!.getBoundingClientRect() };
    const { position, width, height } = getComputedStyle(one, '::after');
    const box = one.getBoundingClientRect();
    if (one.matches('.cc-card__link')) return { one, box: one.closest('.cc-card')!.getBoundingClientRect() };
    if (position !== 'absolute' || !one.matches('a')) return { one, box };
    const [wide, tall] = [Math.max(box.width, parseFloat(width)), Math.max(box.height, parseFloat(height))];
    return { one, box: new DOMRect(box.x + (box.width - wide) / 2, box.y + (box.height - tall) / 2, wide, tall) };
  };
  return { root, parse, contrast, painted, behind, nameOf, controls, target };
};
declare global { interface Window { legible: ReturnType<typeof kit> } }

/** What goes out of the screen, or is cut inside its box. */
const lost = () => {
  const { root, nameOf } = window.legible;
  const width = document.documentElement.clientWidth;
  const all = [...root().querySelectorAll<HTMLElement>('*')].filter((one) => {
    const { overflowX } = getComputedStyle(one);
    const box = one.getBoundingClientRect();
    if (box.width <= 1 || !one.checkVisibility()) return false;
    // What is only for who listens to the screen has no place in it.
    for (let up: HTMLElement | null = one; up; up = up.parentElement) if (getComputedStyle(up).clipPath !== 'none') return false;
    for (let up = one.parentElement; up; up = up.parentElement) if (['auto', 'scroll'].includes(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth && up !== root()) return false;
    const text = [...one.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()).some((node) => { const range = document.createRange(); range.selectNode(node); return range.getBoundingClientRect().right > width + 1; });
    return text || (box.right > width + 1 && box.left < width) || (['hidden', 'clip'].includes(overflowX) && one.textContent && one.scrollWidth > one.clientWidth + 1);
  });
  // Only the innermost: what holds it is wide because of it.
  return all.filter((one) => !all.some((other) => other !== one && one.contains(other))).map((one) => `lost: ${nameOf(one)} in .${one.parentElement!.className}`).slice(0, 5);
};

/** On a phone: 48 px for each target, and 8 px between two that are not rows, days or tabs of the same thing. */
const touched = () => {
  const { controls, target, nameOf } = window.legible;
  if (!matchMedia('(pointer: coarse)').matches) return [];
  // A link inside a sentence is as tall as its text.
  const isInText = (one: Element) => { const line = one.parentElement!.matches('strong') ? one.parentElement! : one; return one.matches('a') && [line, one].some((each) => [...each.parentElement!.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())); };
  const all = [...new Map(controls().filter((one) => !isInText(one)).map(target).map((each) => [each.one, each])).values()];
  const small = all.filter(({ box }) => Math.min(box.width, box.height) < 47.9).map(({ one, box }) => `small: ${nameOf(one)} ${box.width.toFixed(1)} × ${box.height.toFixed(1)}`);
  const same = (one: Element, other: Element, what: string) => { const group = one.closest(what); return group !== null && group === other.closest(what); };
  const isFixed = (one: Element) => Boolean(one.closest('.cc-footer, .cc-tabbar, .cc-report__send'));
  const close = all.flatMap(({ one, box }, i) => all.slice(i + 1).flatMap(({ one: other, box: next }) => {
    // The bars go over the page, and a card that is a link holds other controls.
    if (isFixed(one) !== isFixed(other) || one.contains(other) || same(one, other, '.cc-stack > .cc-card')) return [];
    const gap = Math.max(next.left - box.right, box.left - next.right, next.top - box.bottom, box.top - next.bottom);
    const isRow = same(one, other, 'nav, .cc-month, details') || (same(one, other, 'ul, ol, dl, table, .cc-switches, .cc-help') && !same(one, other, 'li, tr, label, dl > div'));
    return gap < (isRow ? -0.5 : 7.9) ? [`close: ${nameOf(one)} and ${nameOf(other)} ${gap.toFixed(1)}`] : [];
  }));
  return [...small, ...close];
};

/** What is chosen without a circle that says it needs 3:1 against what is not, and a sign that is not only a color. */
const chosen = () => {
  const { root, parse, contrast, behind, nameOf } = window.legible;
  const cards = [...root().querySelectorAll<HTMLElement>('.cc-choice:has(:checked)')].filter((one) => { const input = one.querySelector('input')!; return input.getBoundingClientRect().width <= 1 || getComputedStyle(input).opacity === '0'; });
  const dots = [...root().querySelectorAll('[data-marked=true]')].filter((one) => contrast(parse(getComputedStyle(one, '::after').backgroundColor), behind(one)) < 3).map((one) => `mark is not seen: ${nameOf(one)}`);
  return [...dots, ...[...cards, ...root().querySelectorAll<HTMLElement>('[aria-pressed=true]')].filter((one) => one.checkVisibility()).filter((one) => {
    const inside = behind(one);
    const isFilled = contrast(inside, behind(one.parentElement!)) >= 3;
    const mark = (['::before', '::after'] as const).some((which) => { const { content, borderBottomColor, borderBottomWidth } = getComputedStyle(one, which); return content !== 'none' && parseFloat(borderBottomWidth) >= 2 && contrast(parse(borderBottomColor), inside) >= 3; });
    const { borderTopColor, borderTopWidth, fontWeight } = getComputedStyle(one);
    const isFramed = parseFloat(borderTopWidth) >= 2 && contrast(parse(borderTopColor), behind(one.parentElement!)) >= 3 && Number(fontWeight) >= 700;
    return !isFilled && !mark && !isFramed;
  }).map((one) => `chosen is not seen: ${nameOf(one)}`)];
};

/** The ring of what has the focus: seen, whole and with 3:1 against what is really behind it. */
const ring = () => {
  const { root, parse, contrast, painted, nameOf } = window.legible;
  const one = document.activeElement as HTMLElement;
  if (one === document.body || !root().contains(one) || one === root()) return undefined;
  one.dataset.reached ??= String(document.querySelectorAll('[data-reached]').length);
  const id = one.dataset.reached;
  const holder = [one, one.closest<HTMLElement>('.cc-view__body'), ...((one as HTMLInputElement).labels ?? []), ...(one.parentElement?.querySelectorAll<HTMLElement>('[data-next]') ?? [])].filter((each) => each !== null).find((each) => {
    const { outlineStyle, outlineWidth, opacity } = getComputedStyle(each);
    return outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2 && opacity !== '0' && each.getBoundingClientRect().width > 1;
  });
  if (!holder) return { id, problem: `focus without a ring: ${nameOf(one)}` };
  const { outlineColor, outlineWidth, outlineOffset } = getComputedStyle(holder);
  const out = parseFloat(outlineOffset) + parseFloat(outlineWidth) / 2;
  const { left, right, top, bottom } = holder.getBoundingClientRect();
  const [middle, center] = [(left + right) / 2, (top + bottom) / 2];
  const sides = ([[middle, top - out], [middle, bottom + out], [left - out, center], [right + out, center]] as const).map(([x, y]) => {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return undefined;
    for (let up = out > 0 ? holder.parentElement : holder; up && up !== document.body; up = up.parentElement) {
      const box = up.getBoundingClientRect();
      if (getComputedStyle(up).overflowX !== 'visible' && (x < box.left || x > box.right || y < box.top || y > box.bottom)) return undefined;
    }
    const layers = document.elementsFromPoint(x, y);
    // What is fixed over the page covers the ring.
    const bar = layers.findIndex((layer) => layer.closest('.cc-footer, .cc-tabbar, .cc-report__send') && !layer.closest('.cc-footer, .cc-tabbar, .cc-report__send')!.contains(holder));
    if (bar === 0) return undefined;
    return contrast(parse(outlineColor), painted(layers.filter((layer) => out < 0 || !holder.contains(layer))));
  });
  // One side can be over something else, as a page of a document: with the other three the ring is still seen.
  const seen = sides.filter((side) => side !== undefined).sort((a, b) => b - a);
  if (seen.length < 3) return { id, problem: `focus ring cut or covered (${seen.length} of 4 sides): ${nameOf(one)}` };
  return { id, problem: seen[2]! < 3 ? `focus ring at ${seen[2]!.toFixed(2)}:1: ${nameOf(one)}` : undefined };
};

/** Goes through the screen with the tabulator: everything is reached, and the focus is always seen. */
async function walk(page: Page) {
  const problems = new Set<string>();
  const { count, grouped } = await page.evaluate(() => {
    const all = window.legible.controls().filter((one) => one.tabIndex >= 0);
    // The options of one group are a single stop: the arrows move inside.
    const radios = all.filter((one): one is HTMLInputElement => one.matches('input[type=radio]'));
    return { count: all.length, grouped: radios.length - new Set(radios.map(({ name }) => name)).size };
  });
  const reached = new Set<string>();
  // A date has a stop for its day, its month and its year.
  for (let i = 0, last = ''; i < count * 5 + 10; i += 1) {
    await page.keyboard.press('Tab');
    let now = await page.evaluate(ring);
    // The screen can still be moving to what got the focus.
    if (now?.problem) { await page.waitForTimeout(200); now = await page.evaluate(ring); }
    if (now && last && now.id !== last && now.id === [...reached][0]) break;
    if (now?.problem) problems.add(now.problem);
    if (now) { reached.add(now.id); last = now.id; }
  }
  if (reached.size < count - grouped) problems.add(`the keyboard reaches ${reached.size} of ${count - grouped}`);
  return [...problems];
}

/** Everything that keeps this screen, or the sheet over it, from being read in the sun, touched with gloves or used with a keyboard. */
export async function legible(page: Page) {
  const size = page.viewportSize()!;
  const isPhone = size.width < 1024;
  if (isPhone) await page.setViewportSize({ ...size, width: 360 });
  await page.evaluate(`window.legible = (${kit.toString()})()`);
  await page.evaluate(() => { const [x, y, one] = [scrollX, scrollY, document.activeElement as HTMLElement]; Object.assign(window, { leave: () => { one.focus({ preventScroll: true }); if (one === document.body) (document.activeElement as HTMLElement).blur(); scrollTo(x, y); } }); });
  const { violations } = await new AxeBuilder({ page }).options({ rules: { 'target-size': { enabled: true } } }).analyze();
  const problems = [...violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html.slice(0, 160)}`), ...await page.evaluate(lost), ...await page.evaluate(touched), ...await page.evaluate(chosen), ...await walk(page)];
  await page.evaluate(() => {
    for (const one of document.querySelectorAll<HTMLElement>('[data-reached]')) delete one.dataset.reached;
    const sizes = [...document.querySelectorAll<HTMLElement>('body, body *')].map((one) => [one, parseFloat(getComputedStyle(one).fontSize)] as const);
    for (const [one, was] of sizes) one.style.fontSize = `${was * 2}px`;
  });
  problems.push(...(await page.evaluate(lost)).map((one) => `at 200 %, ${one}`));
  await page.evaluate(() => { for (const one of document.querySelectorAll<HTMLElement>('body, body *')) one.style.removeProperty('font-size'); (window as unknown as { leave: () => void }).leave(); });
  if (isPhone) await page.setViewportSize(size);
  return problems;
}

/** A sheet opened with the keyboard closes with Escape, and the focus goes back to what opened it. */
export async function givesFocusBack(page: Page, opener: Locator) {
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();
}
