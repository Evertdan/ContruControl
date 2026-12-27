import assert from 'node:assert/strict';
import test from 'node:test';
import { authoredLines, check, linkedIssues } from './pr-policy.mjs';

const tree = 'a'.repeat(40);
const body = `## Issue

Part of #7

| Criterio del issue | Prueba que lo demuestra | Resultado |
| --- | --- | --- |
| Utilidad de $106,250 | quote.test.ts | Pasa |

### Comprobación manual

Probé la pantalla en Chrome.

## Lista

- [x] Todo
`;
const shot = (name) => `![${name}](https://example.com/evidencias/${tree}/${name}.png)\n`;
const lab = `Laboratorio: \`${tree}\`\n\n${shot('android-inicio')}${shot('escritorio-inicio')}`;
const evidence = `Árbol probado: \`${tree}\`\n\n${lab}\n`;
const pr = (over = {}) => ({
  title: 'feat(quotes): calcula la utilidad',
  branch: 'feat/cc-303-1-formulas',
  body: evidence + body,
  labels: ['type:feature'],
  issues: [{ number: 7, labels: ['status:approved'] }],
  files: [{ filename: 'core/quotes/domain/quote.ts', additions: 100, deletions: 20 }],
  headTree: tree,
  ...over,
});
const rejects = (over, pattern) => {
  const errors = check(pr(over));
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], pattern);
};

test('accepts a tested pull request', () => assert.deepEqual(check(pr()), []));
test('accepts a body saved from the GitHub web editor', () =>
  assert.deepEqual(check(pr({ body: (evidence + body).replaceAll('\n', '\r\n') })), []));
test('rejects missing test evidence', () => rejects({ body: lab + body }, /falta "Árbol probado"/));
const without = (part) => ({ body: (evidence + body).replace(part, '') });
test('rejects app code that did not run in the lab', () => rejects(without(/Laboratorio: .*/), /laboratorio/));
test('rejects a lab run of different content', () => rejects(without(`Laboratorio: \`${'a'.repeat(4)}`), /laboratorio/));
test('rejects app code without a phone screenshot', () => rejects(without(shot('android-inicio')), /captura/));
test('rejects app code without a desktop screenshot', () => rejects(without(shot('escritorio-inicio')), /captura/));
test('accepts documents without a lab run', () =>
  assert.deepEqual(check(pr({ ...without(lab), files: [{ filename: 'docs/a.md', additions: 1, deletions: 0 }] })), []));
test('rejects evidence hidden in a comment', () => rejects({ body: `<!--\n${evidence}-->\n${lab}${body}` }, /falta "Árbol probado"/));
test('rejects evidence from different content', () => rejects({ headTree: 'b'.repeat(40), files: [] }, /Vuelve a probar/));
test('rejects an empty manual check', () => rejects({ body: evidence + body.replace('Probé la pantalla en Chrome.', '') }, /comprobación manual/));
test('rejects an empty evidence table', () => rejects({ body: evidence + body.replace(/\| Utilidad.*/, '| | | |') }, /tabla/));
test('rejects an empty evidence table next to another table', () => {
  const empty = body.replace(/\| Utilidad.*/, '| | | |');
  rejects({ body: `${evidence}${empty}\n## Notas\n\n| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n` }, /tabla/);
});
test('rejects an evidence row without a result', () => rejects({ body: evidence + body.replace('| Pasa |', '|') }, /tabla/));
test('rejects a removed checklist', () => rejects({ body: evidence + body.replace('- [x] Todo', '') }, /lista/i));
test('rejects a linked issue that does not exist', () => rejects({ issues: [{ number: 99, labels: null }] }, /#99.*no existe/));
test('rejects unchecked boxes', () => rejects({ body: evidence + body.replace('[x]', '[ ]') }, /casillas/));
test('rejects an issue without approval', () => rejects({ issues: [{ number: 7, labels: [] }] }, /status:approved/));
test('rejects a missing issue', () => rejects({ issues: [] }, /una sola línea/));
test('rejects two type labels', () => rejects({ labels: ['type:feature', 'type:bug'] }, /hay 2/));
test('rejects a free-form title', () => rejects({ title: 'Cambios varios' }, /Título/));
test('rejects a free-form branch', () => rejects({ branch: 'cc-303' }, /Rama/));
test('rejects a null body without crashing', () => assert.ok(check(pr({ body: null })).length > 0));

test('limits authored lines unless there is an exception', () => {
  const files = [{ filename: 'a.ts', additions: 300, deletions: 101 }];
  rejects({ files }, /401 líneas/);
  assert.deepEqual(check(pr({ files, labels: ['type:feature', 'size:exception'] })), []);
});
test('ignores generated files when counting lines', () =>
  assert.equal(authoredLines([{ filename: 'package-lock.json', additions: 9000, deletions: 0 }, { filename: 'a.ts', additions: 3, deletions: 1 }]), 4));
test('reads both ways of linking an issue', () => {
  assert.deepEqual(linkedIssues('Closes #12\r\n'), [12]);
  assert.deepEqual(linkedIssues('Part of #3'), [3]);
  assert.deepEqual(linkedIssues('See #9'), []);
});
test('ignores issue links inside comments', () => {
  assert.deepEqual(linkedIssues('<!--\nPart of #1\n-->\nPart of #7'), [7]);
});
