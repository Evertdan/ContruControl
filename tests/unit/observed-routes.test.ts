import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '../..');

test('every API route records its requests and errors', () => {
  const routes = globSync('app/api/**/route.ts', { cwd: root }).filter((file) => file !== 'app/api/health/route.ts');
  expect(routes.length).toBeGreaterThan(0);
  for (const file of routes) {
    const source = readFileSync(join(root, file), 'utf8');
    const pattern = `/${file.replace(/^app\//, '').replace(/\/route\.ts$/, '')}`;
    const methods = [...source.matchAll(/export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b(.*)/g)];
    expect(methods.length, file).toBeGreaterThan(0);
    for (const [, method, rest] of methods) expect(rest, `${file} ${method}`).toContain(`= observed('${pattern}',`);
  }
});
