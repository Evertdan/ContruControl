import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const base = {
  'docs/maquetado/app/Main.html': '',
  'docs/maquetado/web/WebMain.html': '',
  'docs/05-contrato-api.md': '| `GET /api/me` | Perfil |\n',
  'docs/03-modelo-de-datos.md': 'CREATE TABLE users (\n',
  'docs/10-plan-scrum-y-backlog.md': '| CC-001 | Historia | 5 | 01 | Criterio |\n',
  'docs/13-prs-por-historia.md': '### CC-001 · Historia\n\n**PR 1. Base**\n',
  'docs/cobertura.tsv': [
    'tipo\telemento\thistoria\tpr\testado\tdetalle',
    'pantalla\tapp/Main\tCC-001\t1\tplaneado\t',
    'pantalla\tweb/WebMain\tCC-001\t1\tplaneado\t',
    'ruta\tGET /api/me\tCC-001\t1\tplaneado\t',
    'tabla\tusers\tCC-001\t1\tplaneado\t',
    'modulo\t02:Analítica\t-\t-\tfuera\tDecisión',
    '',
  ].join('\n'),
};

function run(t, over = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cobertura-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries({ ...base, ...over })) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return spawnSync(process.execPath, [join(import.meta.dirname, 'check-coverage.mjs'), dir], { encoding: 'utf8' });
}
const rejects = (t, over, pattern) => {
  const result = run(t, over);
  assert.equal(result.status, 1);
  assert.match(result.stderr, pattern);
};
const tsv = base['docs/cobertura.tsv'];

test('accepts complete coverage', (t) => assert.equal(run(t).status, 0));
test('rejects a screen without owner', (t) => rejects(t, { 'docs/maquetado/app/Nueva.html': '' }, /app\/Nueva: aparece 0/));
test('rejects a route without owner', (t) => rejects(t, { 'docs/05-contrato-api.md': '| `GET /api/me` | |\n| `POST /api/x` | |\n' }, /POST \/api\/x: aparece 0/));
test('rejects a table without owner', (t) => rejects(t, { 'docs/03-modelo-de-datos.md': 'CREATE TABLE users (\nCREATE TABLE extra (\n' }, /extra: aparece 0/));
test('rejects a pull request that is not planned', (t) => rejects(t, { 'docs/cobertura.tsv': tsv.replace('app/Main\tCC-001\t1', 'app/Main\tCC-001\t2') }, /CC-001 PR 2 no existe/));
test('rejects a story without pull requests', (t) =>
  rejects(t, { 'docs/10-plan-scrum-y-backlog.md': `${base['docs/10-plan-scrum-y-backlog.md']}| CC-002 | Otra | 5 | 01 | Criterio |\n` }, /CC-002: no tiene PRs/));
test('rejects an item listed twice', (t) => rejects(t, { 'docs/cobertura.tsv': `${tsv}tabla\tusers\tCC-001\t1\tplaneado\t\n` }, /aparece 2/));
test('rejects a missing coverage file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cobertura-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [join(import.meta.dirname, 'check-coverage.mjs'), dir], { encoding: 'utf8' });
  assert.equal(result.status, 1);
});
test('verify.sh always runs the coverage check', () => {
  const lines = readFileSync(join(import.meta.dirname, 'verify.sh'), 'utf8').split('\n');
  assert.ok(lines.includes('node scripts/check-coverage.mjs'));
});
test('names the malformed row and keeps the other errors', (t) =>
  rejects(t, { 'docs/cobertura.tsv': `${tsv}tabla\tusers\n`, 'docs/maquetado/app/Nueva.html': '' }, /[Ff]ila 7[^]*app\/Nueva: aparece 0/));
test('rejects an item that no longer exists', (t) =>
  rejects(t, { 'docs/cobertura.tsv': `${tsv}tabla\tvieja\tCC-001\t1\tplaneado\t\n` }, /tabla vieja: ya no existe/));
test('rejects a planned story missing from the backlog', (t) =>
  rejects(t, { 'docs/13-prs-por-historia.md': `${base['docs/13-prs-por-historia.md']}\n### CC-009 · Otra\n\n**PR 1. X**\n` }, /CC-009: no está/));
test('ignores the _base template table', (t) =>
  assert.equal(run(t, { 'docs/03-modelo-de-datos.md': 'CREATE TABLE _base (\nCREATE TABLE users (\n' }).status, 0));
