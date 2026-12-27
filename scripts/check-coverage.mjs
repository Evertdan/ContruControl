// Fails when a screen, route or table has no owner story and pull request.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const docs = join(process.argv[2] ?? '.', 'docs');
const read = (file) => readFileSync(join(docs, file), 'utf8');
const errors = [];

const expected = {
  pantalla: ['app', 'web'].flatMap((area) =>
    readdirSync(join(docs, 'maquetado', area))
      .filter((file) => file.endsWith('.html'))
      .map((file) => `${area}/${file.slice(0, -5)}`),
  ),
  ruta: [...read('05-contrato-api.md').matchAll(/^\| (`(?:CRUD|GET|POST|PUT|PATCH|DELETE)[^|]*) \|/gm)].map((m) => m[1].replaceAll('`', '')),
  tabla: [...read('03-modelo-de-datos.md').matchAll(/^CREATE TABLE (\w+)/gm)].map((m) => m[1]).filter((name) => name !== '_base'), // template table
};

const backlog = [...read('10-plan-scrum-y-backlog.md').matchAll(/^\| (CC-\d+) \|/gm)].map((m) => m[1]);
const planned = new Map(
  read('13-prs-por-historia.md')
    .split(/^### (?=CC-)/m)
    .slice(1)
    .map((section) => [section.match(/^CC-\d+/)[0], [...section.matchAll(/^\*\*PR (\d+)\. /gm)].map((m) => m[1])]),
);
for (const story of backlog) if (!planned.get(story)?.length) errors.push(`${story}: no tiene PRs en docs/13.`);
for (const story of planned.keys()) if (!backlog.includes(story)) errors.push(`${story}: no está en docs/10.`);

const rows = [];
for (const [index, line] of read('cobertura.tsv').replace(/\n+$/, '').split('\n').entries()) {
  if (index === 0) continue;
  const row = line.split('\t');
  if (row.length === 6) rows.push(row);
  else errors.push(`Fila ${index + 1} de docs/cobertura.tsv: tiene ${row.length} columnas; deben ser 6.`);
}
for (const [kind, item, story, prs, state] of rows) {
  if (state === 'fuera') continue;
  if (!prs.split(',').every((pr) => planned.get(story)?.includes(pr))) errors.push(`${kind} ${item}: ${story} PR ${prs} no existe.`);
}
for (const [kind, items] of Object.entries(expected)) {
  const covered = rows.filter((row) => row[0] === kind).map((row) => row[1]);
  for (const item of items) {
    const times = covered.filter((other) => other === item).length;
    if (times !== 1) errors.push(`${kind} ${item}: aparece ${times} veces en docs/cobertura.tsv; debe aparecer una.`);
  }
  for (const item of covered) if (!items.includes(item)) errors.push(`${kind} ${item}: ya no existe.`);
}

if (errors.length) {
  console.error(`Cobertura incompleta:\n${errors.join('\n')}`);
  process.exit(1);
}
console.log(`Cobertura completa: ${Object.entries(expected).map(([kind, items]) => `${items.length} de tipo ${kind}`).join(', ')}.`);
