// Fails when a Markdown file links to a local file that does not exist.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const files = execFileSync('git', ['ls-files', '-z', '--', '*.md'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const broken = files.flatMap((file) =>
  [...readFileSync(file, 'utf8').matchAll(/\]\(([^)#\s]+)/g)]
    .map((m) => m[1])
    .filter((link) => !/^[a-z]+:/i.test(link) && !existsSync(join(dirname(file), decodeURI(link))))
    .map((link) => `${file}: ${link}`),
);
if (broken.length) {
  console.error(`Enlaces rotos:\n${broken.join('\n')}`);
  process.exit(1);
}
console.log(`Enlaces correctos en ${files.length} documentos.`);
