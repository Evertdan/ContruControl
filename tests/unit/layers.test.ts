import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ESLint } from 'eslint';
import { afterAll, beforeAll, expect, test } from 'vitest';

const root = join(import.meta.dirname, '../..');
const files = [
  'app/api/quotes/route.ts',
  'app/quotes/page.tsx',
  'components/ui/button.tsx',
  'core/shared/money.ts',
  'core/quotes/domain/total.ts',
  'core/quotes/application/create.ts',
  'core/finance/domain/tax.ts',
  'core/finance/application/pay.ts',
  'db/client.ts',
  'lib/offline/queue.ts',
];
let dir: string;
let eslint: ESLint;
const cwd = process.cwd();

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'layers-'));
  for (const file of [...files, 'tsconfig.json']) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), file.endsWith('.json') ? '{"compilerOptions":{"paths":{"@/*":["./*"]}}}' : 'export const x = 1;\n');
  }
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
  process.env.ESLINT_PLUGIN_BOUNDARIES_ROOT_PATH = dir;
  process.chdir(dir); // the resolver reads tsconfig.json from here
  eslint = new ESLint({ cwd: dir, overrideConfigFile: join(root, 'eslint.config.mjs') });
});
afterAll(() => {
  process.chdir(cwd);
  rmSync(dir, { recursive: true, force: true });
});

async function errors(file: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath: join(dir, file) });
  return result!.messages.filter((m) => m.severity === 2).map((m) => m.ruleId ?? m.message);
}
const importing = (path: string) => `import { x } from '${path}';\nexport const y = x;\n`;

test.each([
  ['app/quotes/page.tsx', '@/components/ui/button'],
  ['app/quotes/page.tsx', '@/lib/offline/queue'],
  ['app/quotes/page.tsx', '@/core/quotes/domain/total'],
  ['app/api/quotes/route.ts', '@/core/quotes/application/create'],
  ['core/quotes/application/create.ts', '@/core/quotes/domain/total'],
  ['core/quotes/application/create.ts', '@/db/client'],
  ['core/quotes/application/create.ts', '@/core/finance/application/pay'],
  ['core/quotes/domain/total.ts', '@/core/shared/money'],
])('%s can import %s', async (file, target) => expect(await errors(file, importing(target))).toEqual([]));

test.each([
  ['app/quotes/page.tsx', '@/db/client'],
  ['app/quotes/page.tsx', '@/core/quotes/application/create'],
  ['components/ui/button.tsx', '@/db/client'],
  ['app/api/quotes/route.ts', '@/db/client'],
  ['core/quotes/application/create.ts', '@/app/api/quotes/route'],
  ['core/quotes/application/create.ts', '@/core/finance/domain/tax'],
  ['core/quotes/domain/total.ts', '@/core/finance/domain/tax'],
  ['core/quotes/domain/total.ts', '@/core/quotes/application/create'],
  ['core/quotes/domain/total.ts', '@/db/client'],
  ['core/quotes/domain/total.ts', '../../../db/client'],
  ['db/client.ts', '@/core/quotes/application/create'],
])('%s cannot import %s', async (file, target) =>
  expect(await errors(file, importing(target))).toContain('boundaries/dependencies'));

test.each([
  ["import { z } from 'zod';\nexport const y = z;\n", 'no-restricted-imports'],
  ['export const y = Date.now();\n', 'no-restricted-syntax'],
  ['export const y = new Date();\n', 'no-restricted-syntax'],
  ["export const y = fetch('/x');\n", 'no-restricted-globals'],
  ['export const y = process.env.X;\n', 'no-restricted-globals'],
  ['export const y = (v: any) => v;\n', '@typescript-eslint/no-explicit-any'],
])('domain rejects %j', async (code, rule) => expect(await errors('core/quotes/domain/total.ts', code)).toContain(rule));

test('domain accepts a date it receives', async () =>
  expect(await errors('core/quotes/domain/total.ts', 'export const y = (at: string) => new Date(at);\n')).toEqual([]));
test('application does not know HTTP', async () =>
  expect(await errors('core/quotes/application/create.ts', importing('next/server'))).toContain('no-restricted-imports'));
test('a file outside the layers is rejected', async () =>
  expect(await errors('core/quotes/helpers.ts', 'export const x = 1;\n')).toContain('boundaries/no-unknown-files'));
