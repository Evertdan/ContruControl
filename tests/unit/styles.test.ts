import { globSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (pattern: string) => globSync(pattern).map((path) => readFileSync(path, 'utf8')).join('\n');
const classes = (text: string, pattern: RegExp) => new Set([...text.matchAll(pattern)].map(([, name]) => name));

test('every style that a screen uses exists', () => {
  const defined = classes(read('app/styles/*.css'), /\.(cc-[\w-]+)/g);
  const used = classes(read('{app,components}/**/*.tsx'), /(?<=className=(?:"|\{)[^\n>]*?)\b(cc-[a-z][\w-]*[a-z])(?![\w$-])/g);
  expect(used.size).toBeGreaterThan(50);
  expect([...used].filter((name) => !defined.has(name))).toEqual([]);
});
