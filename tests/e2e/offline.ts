import type { Page } from '@playwright/test';
import { buildSync } from 'esbuild';

const modules = ['store', 'queue', 'records', 'sync', 'space', 'photos', 'attendance', 'daily-logs', 'close-log', 'dashboard'];
const source = modules.map((name) => `export * from './lib/offline/${name}.ts';`).join('\n');
const { outputFiles } = buildSync({ stdin: { contents: source, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'offline', footer: { js: 'globalThis.offline = offline;' }, tsconfig: 'tsconfig.json' });

/** Opens the app and gives the test the same code that its screens use, in a real browser. */
export async function openPhone(page: Page) {
  await page.goto('/');
  await loadOffline(page);
}
export const loadOffline = (page: Page) => page.evaluate(outputFiles[0]!.text);
