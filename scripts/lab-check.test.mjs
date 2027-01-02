// Runs the real infra/lab/check.sh in a temporary repository. Nothing here reaches the lab: ssh, docker, node and the deploy are fake.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '..');
const which = (name) => execFileSync('which', [name], { encoding: 'utf8' }).trim();

/** `evidence` is what the fake evidence.mjs does, in shell. */
function lab(t, evidence, { isVerified = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'lab-check-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const [dir, bin, origin] = ['repo', 'bin', 'origin.git'].map((name) => join(base, name));
  mkdirSync(join(dir, 'infra/lab'), { recursive: true });
  mkdirSync(bin);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, LAB_HOST: 'lab.invalid', ANDROID_HOST: 'phone.invalid', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
  delete env.LAB_REF;
  for (const who of ['AUTHOR', 'COMMITTER']) Object.assign(env, { [`GIT_${who}_NAME`]: 't', [`GIT_${who}_EMAIL`]: 't@example.com' });
  const git = (...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const script = (path, content) => writeFileSync(path, `#!/bin/sh\n${content}\n`, { mode: 0o755 });

  script(join(bin, 'ssh'), 'case "$*" in *flock*) echo ok; exec cat >/dev/null ;; *readlink*) echo v1 ;; esac');
  script(join(bin, 'docker'), 'case $1 in run) echo browser ;; logs) echo "Listening on" ;; esac');
  script(join(bin, 'node'), `case $1 in -e) echo 1 ;; -p) echo 1.0.0 ;; infra/lab/evidence.mjs) ${evidence} ;; *) exit 9 ;; esac`);
  // The 15 minutes last one second here.
  script(join(bin, 'timeout'), `for one; do shift; [ "$one" = 15m ] && one=1s; set -- "$@" "$one"; done\nexec "${which('timeout')}" "$@"`);
  script(join(dir, 'infra/lab/deploy.sh'), 'echo "deployed v1"');
  cpSync(join(root, 'infra/lab/check.sh'), join(dir, 'infra/lab/check.sh'));
  writeFileSync(join(dir, '.gitignore'), '.lab/\n');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'chore: start');
  git('init', '-q', '--bare', origin);
  git('remote', 'add', 'origin', origin);
  git('push', '-q', 'origin', 'HEAD:refs/heads/evidencias');
  const tree = git('rev-parse', 'HEAD^{tree}');
  if (isVerified) writeFileSync(join(dir, '.git/verified-trees'), `${tree}\n`);

  const published = () => git('ls-remote', 'origin', 'evidencias');
  const before = published();
  // To a file: the script opens /dev/stderr, which cannot be done with the socket that Node gives.
  const errors = join(base, 'errors');
  const { status, stdout } = spawnSync('infra/lab/check.sh', ['--publish', '/'], { cwd: dir, env, encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', openSync(errors, 'w')] });
  const trees = join(dir, '.git/lab-trees');
  return { status, stdout, stderr: readFileSync(errors, 'utf8'), tree, isPublished: published() !== before, recorded: existsSync(trees) ? readFileSync(trees, 'utf8') : '' };
}
const screenshot = 'echo x >"$OUT/inicio.png"';

test('screenshots that never end are cut, and nothing is recorded or published', (t) => {
  const result = lab(t, `${screenshot}; exec sleep 20`);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /se cortó/);
  assert.deepEqual([result.recorded, result.isPublished], ['', false]);
});

test('a process that ignores the signal to stop is reported the same', (t) => {
  const result = lab(t, `${screenshot}; kill -KILL $$`);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /se cortó/);
  assert.deepEqual([result.recorded, result.isPublished], ['', false]);
});

test('screenshots that end are recorded and published', (t) => {
  const result = lab(t, screenshot);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp(`Laboratorio: \`${result.tree}\``));
  assert.deepEqual([result.recorded, result.isPublished], [`${result.tree}\n`, true]);
});

test('a screen that fails keeps its own message and publishes nothing', (t) => {
  const result = lab(t, `${screenshot}; echo "FALLA inicio" >&2; exit 1`);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /FALLA inicio/);
  assert.doesNotMatch(result.stderr, /se cortó/);
  assert.deepEqual([result.recorded, result.isPublished], ['', false]);
});

test('what was not verified does not reach the lab', (t) => {
  const result = lab(t, screenshot, { isVerified: false });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Primero ejecuta scripts\/verify\.sh/);
  assert.deepEqual([result.recorded, result.isPublished], ['', false]);
});
