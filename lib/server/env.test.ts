import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseEnv } from './env.ts';

const valid = { DATABASE_URL: 'postgresql://cc_app:x@localhost:5432/app', APP_URL: 'https://localhost', BETTER_AUTH_SECRET: 'x'.repeat(32) };

test('accepts the required variables', () => expect(parseEnv(valid)).toEqual(valid));
test('names every missing variable', () => {
  expect(() => parseEnv({})).toThrow(/DATABASE_URL[^]*APP_URL/);
  expect(() => parseEnv({ ...valid, APP_URL: '' })).toThrow(/APP_URL/);
  expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: 'corta' })).toThrow(/BETTER_AUTH_SECRET/);
});
test('a storage address without its protocol stops the start', () => {
  expect(() => parseEnv({ ...valid, STORAGE_ENDPOINT: 'files.example.test' })).toThrow(/STORAGE_ENDPOINT/);
  expect(parseEnv({ ...valid, STORAGE_ENDPOINT: '' })).toMatchObject(valid);
});
test('the keys of the phone notices go together, whole and with https', () => {
  const keys = { NEXT_PUBLIC_VAPID_PUBLIC_KEY: Buffer.alloc(65, 1).toString('base64url'), VAPID_PRIVATE_KEY: Buffer.alloc(32, 1).toString('base64url'), APP_URL: 'https://app.test' };
  expect(parseEnv({ ...valid, ...keys })).toMatchObject(keys);
  for (const wrong of [{ NEXT_PUBLIC_VAPID_PUBLIC_KEY: '' }, { VAPID_PRIVATE_KEY: 'YQ' }]) expect(() => parseEnv({ ...valid, ...keys, ...wrong })).toThrow(/VAPID/);
  expect(() => parseEnv({ ...valid, ...keys, APP_URL: 'http://app.test' })).toThrow(/APP_URL/);
});
test('the emails need a sender', () => {
  const mail = { SMTP_URL: 'smtp://127.0.0.1:1025', MAIL_FROM: 'ContruControl <avisos@ejemplo.test>' };
  expect(parseEnv({ ...valid, ...mail })).toMatchObject(mail);
  expect(() => parseEnv({ ...valid, ...mail, MAIL_FROM: '' })).toThrow(/MAIL_FROM/);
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

test('the data of the legal texts can wait, but a wrong one stops the start', () => {
  expect(() => parseEnv({ ...valid, LEGAL_RFC: '', LEGAL_DATE: '', LEGAL_EMAIL: '' })).not.toThrow();
  for (const [name, value] of [['LEGAL_RFC', 'ABC'], ['LEGAL_DATE', '15/01/2027'], ['LEGAL_EMAIL', 'correo']] as const) expect(() => parseEnv({ ...valid, [name]: value })).toThrow(new RegExp(name));
});
