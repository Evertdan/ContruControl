import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const script = join(import.meta.dirname, 'check-secrets.sh');

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'secrets-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: 'pipe' });
  const write = (content, file = 'config.txt') => {
    writeFileSync(join(dir, file), content);
    git('add', '-A');
  };
  const commit = (...content) => {
    write(...content);
    git('commit', '-qm', 'chore: config');
  };
  const run = (env = {}) => {
    const result = spawnSync(script, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
    return { status: result.status, output: result.stdout + result.stderr };
  };
  git('init', '-q', '-b', 'main');
  commit('sin secretos\n');
  return { dir, git, write, commit, run };
}
const fakeToken = () => `ghp_${randomBytes(27).toString('hex').slice(0, 36)}`; // never a real one

test('a secret is found even if a later commit removed it, and it is not printed', (t) => {
  const r = repo(t);
  assert.equal(r.run().status, 0);
  const fake = fakeToken();
  r.commit(`token = "${fake}"\n`);
  r.commit('sin secretos\n');
  const { status, output } = r.run();
  assert.equal(status, 1);
  assert.match(output, /Hay secretos/);
  assert.doesNotMatch(output, new RegExp(fake));
});

test('a secret added while merging is found, unless the reviewed list allows it', (t) => {
  const r = repo(t);
  r.git('switch', '-qc', 'other');
  r.commit('otro\n', 'other.txt');
  r.git('switch', '-q', 'main');
  r.commit('main\n', 'main.txt');
  r.git('merge', '-q', '--no-commit', '--no-ff', 'other');
  const fake = fakeToken();
  r.write(`token = "${fake}"\n`);
  r.git('commit', '-qm', 'chore: merge');
  assert.equal(r.run().status, 1);
  writeFileSync(join(r.dir, '.gitleaks.toml'), `[extend]\nuseDefault = true\n[allowlist]\nregexes = ['''${fake}''']\n`);
  assert.equal(r.run().status, 0);
});

test('a scan that cannot run fails without announcing a leak', (t) => {
  const { status, output } = repo(t).run({ DOCKER_HOST: 'unix:///nonexistent.sock' });
  assert.equal(status, 1);
  assert.match(output, /No se pudo buscar secretos/);
  assert.doesNotMatch(output, /Hay secretos/);
});
