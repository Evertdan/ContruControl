import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseEnv } from './env.ts';

const valid = { DATABASE_URL: 'postgresql://cc_app:x@localhost:5432/app', APP_URL: 'https://localhost' };

test('accepts the required variables', () => expect(parseEnv(valid)).toEqual(valid));
test('names every missing variable', () => {
  expect(() => parseEnv({})).toThrow(/DATABASE_URL[^]*APP_URL/);
  expect(() => parseEnv({ ...valid, APP_URL: '' })).toThrow(/APP_URL/);
});
test('a storage address without its protocol stops the start', () => {
  expect(() => parseEnv({ ...valid, STORAGE_ENDPOINT: 'files.example.test' })).toThrow(/STORAGE_ENDPOINT/);
  expect(parseEnv({ ...valid, STORAGE_ENDPOINT: '' })).toMatchObject(valid);
});
test('never prints a value', () => {
  const secret = 'clave-secreta';
  expect(() => parseEnv({ ...valid, DATABASE_URL: secret })).toThrow(/DATABASE_URL/);
  expect(() => parseEnv({ ...valid, DATABASE_URL: secret })).not.toThrow(secret);
});
test('.env.example lists every variable of guide 12 without values', () => {
  const guide = readFileSync('docs/12-entorno-y-despliegue.md', 'utf8').split('## Variables')[1]!.split('\n## ')[0]!;
  const names = guide.split('\n').filter((l) => l.startsWith('| `')).flatMap((l) => [...l.split('|')[1]!.matchAll(/`(\w+)`/g)].map((m) => m[1]));
  const example = readFileSync('.env.example', 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  expect(example.sort()).toEqual(names.map((n) => `${n}=`).sort());
});
