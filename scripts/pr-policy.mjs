// Checks that a pull request follows AGENTS.md. Pure rules first, GitHub access at the end.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MAX_LINES = 400;
const TYPES = 'build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test';
const TITLE = new RegExp(`^(${TYPES})(\\([a-z0-9._-]+\\))?!?: .+`);
const BRANCH = new RegExp(`^(${TYPES})/[a-z0-9._-]+$`);
// Generated files and imported mockups: they are reviewed by their source, not line by line.
const NOT_AUTHORED = [/(^|\/)package-lock\.json$/, /^docs\/maquetado\//, /\.snap$/, /^db\/migrations\/meta\//];

// Code that users run: it must work in the lab, on a phone and on a desktop. Same list as .githooks/pre-push.
const APP = /^((app|components|core|db|lib|public)\/|(package\.json|next\.config\.ts|(instrumentation|proxy)\.ts)$)/;

const visible = (body) => (body ?? '').replaceAll('\r\n', '\n').replace(/<!--[\s\S]*?-->/g, '');

export const linkedIssues = (body) =>
  [...visible(body).matchAll(/^\s*(?:Closes|Part of)\s+#(\d+)\s*$/gim)].map((m) => Number(m[1]));

export const authoredLines = (files) =>
  files
    .filter((f) => !NOT_AUTHORED.some((re) => re.test(f.filename)))
    .reduce((total, f) => total + f.additions + f.deletions, 0);

/** @returns {string[]} one message per broken rule */
export function check({ title, branch, body, labels, issues, files, headTree }) {
  const errors = [];
  const text = visible(body);

  if (!TITLE.test(title)) errors.push('Título: usa Conventional Commits, por ejemplo "feat(quotes): calcula la utilidad".');
  if (!BRANCH.test(branch)) errors.push('Rama: usa tipo/descripcion, por ejemplo "feat/cc-303-1-formulas".');

  if (issues.length !== 1) errors.push('Issue: incluye una sola línea "Part of #N", o "Closes #N" en el último PR de la historia.');
  for (const issue of issues) {
    if (!issue.labels) errors.push(`Issue #${issue.number}: no existe.`);
    else if (!issue.labels.includes('status:approved')) errors.push(`Issue #${issue.number}: falta la etiqueta status:approved.`);
  }

  const types = labels.filter((l) => l.startsWith('type:'));
  if (types.length !== 1) errors.push(`Etiquetas: se necesita exactamente una type:*; hay ${types.length}.`);

  const tested = /^Árbol probado: `([0-9a-f]{40})`\s*$/m.exec(text)?.[1];
  if (!tested) errors.push('Evidencia: falta "Árbol probado". Ejecuta scripts/verify.sh y pega su resultado.');
  else if (tested !== headTree) errors.push(`Evidencia: se probó ${tested.slice(0, 8)}, pero el PR contiene ${headTree.slice(0, 8)}. Vuelve a probar.`);

  if (files.some((f) => APP.test(f.filename))) {
    if (/^Laboratorio: `([0-9a-f]{40})`\s*$/m.exec(text)?.[1] !== headTree) {
      errors.push('Evidencia: este contenido no se probó en el laboratorio. Ejecuta infra/lab/check.sh --publish y pega su resultado.');
    }
    const shots = [...text.matchAll(/!\[(android|escritorio)-[^\]]*\]\((\S+)\)/g)].filter((m) => m[2].includes(headTree)).map((m) => m[1]);
    if (new Set(shots).size < 2) errors.push('Evidencia: falta una captura de Android y otra de escritorio de este contenido.');
  }

  const manual = /^### Comprobación manual\s*\n([\s\S]*?)(?=^#{2,3} |(?![\s\S]))/m.exec(text)?.[1].trim();
  if (!manual) errors.push('Evidencia: describe la comprobación manual, o escribe "No aplica" y el motivo.');
  const table = /^\| Criterio del issue \|.*\n\|[ :|-]+\|\s*\n((?:\|.*\|\s*(?:\n|$))*)/m.exec(text)?.[1] ?? '';
  const complete = table.split('\n').some((row) => {
    const cells = row.trim().slice(1, -1).split('|');
    return cells.length === 3 && cells.every((cell) => cell.trim());
  });
  if (!complete) errors.push('Evidencia: completa la tabla con al menos un criterio, su prueba y su resultado.');

  if (/^\s*- \[ \]/m.test(text)) errors.push('Lista: quedan casillas sin marcar.');
  else if (!/^\s*- \[x\]/im.test(text)) errors.push('Lista: falta la lista de la plantilla.');

  const lines = authoredLines(files);
  if (lines > MAX_LINES && !labels.includes('size:exception')) {
    errors.push(`Tamaño: ${lines} líneas; el máximo es ${MAX_LINES}. Divide el PR o pide size:exception.`);
  }
  return errors;
}

async function github(path) {
  const res = await fetch(`${process.env.GITHUB_API_URL}/repos/${process.env.GITHUB_REPOSITORY}/${path}`, {
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw Object.assign(new Error(`GitHub ${res.status}: ${path}`), { status: res.status });
  return res.json();
}

async function main() {
  const { pull_request: event } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  // Read the current state: labels or text may have changed since the event.
  const pr = await github(`pulls/${event.number}`);
  const files = [];
  for (let page = 1; ; page += 1) {
    const batch = await github(`pulls/${pr.number}/files?per_page=100&page=${page}`);
    files.push(...batch);
    if (batch.length < 100) break;
  }
  const issues = await Promise.all(
    linkedIssues(pr.body ?? '').map(async (n) => {
      try {
        const issue = await github(`issues/${n}`);
        return { number: n, labels: issue.labels.map((l) => l.name) };
      } catch (error) {
        if (error.status === 404) return { number: n, labels: null };
        throw error;
      }
    }),
  );
  const commit = await github(`git/commits/${pr.head.sha}`);
  const errors = check({
    title: pr.title,
    branch: pr.head.ref,
    body: pr.body,
    labels: pr.labels.map((l) => l.name),
    issues,
    files,
    headTree: commit.tree.sha,
  });
  for (const e of errors) console.log(`::error::${e}`);
  if (errors.length) process.exit(1);
  console.log('El PR cumple las reglas.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
