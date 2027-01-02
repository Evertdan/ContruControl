// Runs the real scripts inside temporary repositories.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '..');

function repo(t, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'contrucontrol-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, '.git-test-bin');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, CI: '', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
  delete env.NODE_TEST_CONTEXT;
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, env, encoding: 'utf8' }).trim();
  git('init', '-q');
  mkdirSync(join(dir, 'scripts'));
  mkdirSync(join(dir, '.githooks'));
  for (const file of ['scripts/verify.sh', 'scripts/check-links.mjs', '.githooks/pre-push']) cpSync(join(root, file), join(dir, file));
  writeFileSync(join(dir, 'scripts/check-coverage.mjs'), ''); // has its own tests
  writeFileSync(join(dir, 'scripts/check-secrets.sh'), '#!/bin/sh\nexit 0\n'); // has its own tests
  chmodSync(join(dir, 'scripts/check-secrets.sh'), 0o755);
  // shellcheck itself is not under test here.
  mkdirSync(bin);
  writeFileSync(join(bin, 'shellcheck'), '#!/bin/sh\n');
  chmodSync(join(bin, 'shellcheck'), 0o755);
  writeFileSync(join(dir, '.gitignore'), '.git-test-bin/\n');
  const all = { 'README.md': 'Hola\n', 'scripts/ok.test.mjs': '', ...files };
  for (const [name, content] of Object.entries(all)) writeFileSync(join(dir, name), content);
  git('add', '-A');
  git('commit', '-qm', 'chore: start');
  const run = (cmd, args = [], input = '', extra = {}) => spawnSync(cmd, args, { cwd: dir, env: { ...env, ...extra }, input, encoding: 'utf8' });
  const verified = () => {
    const path = join(dir, '.git/verified-trees');
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  };
  const push = (sha = git('rev-parse', 'HEAD')) => run('.githooks/pre-push', [], `refs/heads/x ${sha} refs/heads/x ${'0'.repeat(40)}\n`);
  return { dir, git, run, push, verified };
}

test('the hook allows only verified content', (t) => {
  const r = repo(t);
  assert.equal(r.push().status, 1);
  const result = r.run('scripts/verify.sh');
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, new RegExp(`Árbol probado: \`${r.git('rev-parse', 'HEAD^{tree}')}\``));
  assert.equal(r.push().status, 0);
  writeFileSync(join(r.dir, 'README.md'), 'Cambio\n');
  r.git('commit', '-qam', 'docs: change');
  assert.equal(r.push().status, 1);
});

test('the hook allows deleting a remote branch', (t) => assert.equal(repo(t).push('0'.repeat(40)).status, 0));

test('verify rejects uncommitted changes', (t) => {
  const r = repo(t);
  writeFileSync(join(r.dir, 'README.md'), 'Cambio\n');
  assert.equal(r.run('scripts/verify.sh').status, 1);
  assert.equal(r.verified(), '');
});

test('verify records nothing when a check fails', (t) => {
  const r = repo(t, { 'scripts/ok.test.mjs': 'throw new Error("no");' });
  assert.notEqual(r.run('scripts/verify.sh').status, 0);
  assert.equal(r.verified(), '');
});

test('verify rejects a commit made while the checks run', (t) => {
  const r = repo(t, {
    'scripts/ok.test.mjs': `import { execSync } from 'node:child_process';
execSync('git -c user.name=t -c user.email=t@example.com rm -q README.md && git -c user.name=t -c user.email=t@example.com commit -qm "docs: sneak"');`,
  });
  const result = r.run('scripts/verify.sh');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cambió durante las pruebas/);
  assert.equal(r.verified(), '');
});

test('verify does not offer CI output as evidence', (t) => {
  const r = repo(t);
  const result = r.run('scripts/verify.sh', [], '', { CI: 'true' });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /Árbol probado/);
  assert.match(result.stdout, /CI=true/);
  assert.equal(r.verified(), '');
});

test('verify rejects a broken link', (t) => {
  const result = repo(t, { 'README.md': '[x](no-existe.md)\n' }).run('scripts/verify.sh');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no-existe\.md/);
});

test('the hook asks for a lab run only when the app changes', (t) => {
  const r = repo(t);
  mkdirSync(join(r.dir, 'app'));
  writeFileSync(join(r.dir, 'app/page.tsx'), 'export {};\n');
  r.git('add', '-A');
  r.git('commit', '-qm', 'feat: page');
  const tree = r.git('rev-parse', 'HEAD^{tree}');
  writeFileSync(join(r.dir, '.git/verified-trees'), `${tree}\n`);
  assert.equal(r.push().status, 1);
  assert.match(r.push().stderr, /infra\/lab\/check\.sh/);
  writeFileSync(join(r.dir, '.git/lab-trees'), `${tree}\n`);
  assert.equal(r.push().status, 0);
});

test('the evidence branch accepts only images', (t) => {
  const r = repo(t);
  const push = () => r.run('.githooks/pre-push', [], `HEAD ${r.git('rev-parse', 'HEAD')} refs/heads/evidencias ${'0'.repeat(40)}\n`);
  assert.equal(push().status, 1);
  r.git('rm', '-rqf', '--cached', '.');
  writeFileSync(join(r.dir, 'a.png'), 'x');
  r.git('add', '-f', 'a.png');
  r.git('commit', '-qm', 'docs: image');
  assert.equal(push().status, 0);
});

const app = (over = {}) => {
  const scripts = { lint: 'true', typecheck: 'true', test: 'true', 'test:integration': 'true', build: 'true', 'test:e2e': 'true', 'test:journeys': 'true' };
  return {
    'package.json': JSON.stringify({ name: 'x', version: '1.0.0', scripts: { ...scripts, ...over } }),
    'package-lock.json': JSON.stringify({ name: 'x', version: '1.0.0', lockfileVersion: 3, packages: { '': { name: 'x', version: '1.0.0' } } }),
  };
};

test('verify names the app task that fails and records nothing', (t) => {
  const broken = repo(t, app({ typecheck: 'false' }));
  const result = broken.run('scripts/verify.sh');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Fallaron: typecheck/);
  assert.equal(broken.verified(), '');
  assert.equal(repo(t, app()).run('scripts/verify.sh').status, 0);
});

test('verify stops when a commit has a secret or a dependency is vulnerable', (t) => {
  const leaked = repo(t, app());
  writeFileSync(join(leaked.dir, 'scripts/check-secrets.sh'), '#!/bin/sh\nexit 1\n');
  leaked.git('commit', '-qam', 'test: leak');
  const secret = leaked.run('scripts/verify.sh');
  assert.equal(secret.status, 1);
  assert.match(secret.stderr, /Fallaron: check-secrets/);

  const vulnerable = repo(t, app());
  const npm = execFileSync('which', ['npm'], { encoding: 'utf8' }).trim();
  writeFileSync(join(vulnerable.dir, '.git-test-bin/npm'), `#!/bin/sh\n[ "$1" = audit ] && exit 1\nexec "${npm}" "$@"\n`, { mode: 0o755 });
  const audit = vulnerable.run('scripts/verify.sh');
  assert.equal(audit.status, 1);
  assert.match(audit.stderr, /Fallaron: audit/);
  assert.equal(leaked.verified() + vulnerable.verified(), '');
});

/** An app whose `npm audit` answers one of these each time, and then the last one again. */
function audited(t, ...answers) {
  const r = repo(t, app());
  const bin = join(r.dir, '.git-test-bin');
  const npm = execFileSync('which', ['npm'], { encoding: 'utf8' }).trim();
  answers.forEach(({ text, status }, i) => writeFileSync(join(bin, `answer-${i + 1}`), `cat <<'END' >&2\n${text}\nEND\nexit ${status}\n`));
  writeFileSync(join(bin, 'npm'), `#!/bin/sh
[ "$1" = audit ] || exec "${npm}" "$@"
echo "$@" >>"${bin}/calls"
n=$(wc -l <"${bin}/calls")
[ "$n" -le ${answers.length} ] || n=${answers.length}
. "${bin}/answer-$((n))"
`, { mode: 0o755 });
  writeFileSync(join(bin, 'sleep'), '#!/bin/sh\n', { mode: 0o755 });
  const result = r.run('scripts/verify.sh');
  return { ...result, verified: r.verified(), calls: readFileSync(join(bin, 'calls'), 'utf8').trim().split('\n') };
}
const offline = { text: 'npm warn audit request to https://registry.npmjs.org/-/npm/v1/security/advisories/bulk failed, reason: getaddrinfo ENOTFOUND registry.npmjs.org\nnpm error audit endpoint returned an error', status: 1 };
const clean = { text: 'found 0 vulnerabilities', status: 0 };

test('verify asks for the vulnerabilities again when the registry did not answer', (t) => {
  const result = audited(t, offline, offline, clean);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, Array(3).fill('audit --audit-level=high'));
  assert.notEqual(result.verified, '');
});

test('verify fails when the registry never answers, whatever npm says', (t) => {
  for (const status of [1, 0]) {
    const result = audited(t, { ...offline, status });
    assert.equal(result.status, 1);
    assert.equal(result.calls.length, 3);
    assert.match(result.stderr, /No se pudo revisar si hay dependencias vulnerables/);
    assert.match(result.stderr, /Fallaron: audit/);
    assert.equal(result.verified, '');
  }
});

test('verify does not ask again about a vulnerability or another problem', (t) => {
  // The title of a vulnerability can name an error of the network.
  for (const text of ['lodash  <4.17.5\nSeverity: high\nETIMEDOUT: audit endpoint returned an error\n1 high severity vulnerability', 'npm error code ENOLOCK']) {
    const result = audited(t, { text, status: 1 }, clean);
    assert.equal(result.status, 1);
    assert.equal(result.calls.length, 1);
    assert.ok(result.stderr.includes(text));
    assert.match(result.stderr, /Fallaron: audit/);
    assert.equal(result.verified, '');
  }
});
