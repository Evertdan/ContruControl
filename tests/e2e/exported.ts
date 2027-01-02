import { expect, type Page } from '@playwright/test';

/** Opens the export panel, which says `summary` of what goes out, or says nothing without it, and closes it. */
export async function exportSays(page: Page, summary?: string) {
  await page.getByRole('button', { name: 'Exportar' }).filter({ visible: true }).click();
  const sheet = page.getByRole('dialog', { name: /^Exportar/ });
  await expect(sheet.getByText('Formato')).toBeVisible();
  const line = sheet.locator('form > .cc-note');
  await (summary ? expect(line).toHaveText(summary) : expect(line).toHaveCount(0));
  await sheet.getByRole('button', { name: 'Cancelar' }).click();
}
