import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The data repo's owner comes from settings: nothing in the code names an account.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tb-owner-'));

/** A PATH with stand-ins for the tools that would touch the machine or the network. */
function fakeBin(dir, names) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const [name, body] of Object.entries(names)) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }
  return `${bin}:${process.env.PATH}`;
}

function install(home, env = {}, args = []) {
  const PATH = fakeBin(home, { systemctl: 'exit 0', gh: 'exit 0', claude: 'exit 0', loginctl: 'echo yes' });
  return spawnSync('bash', [path.join(ROOT, 'scripts/agent-runner/install.sh'), ...args], {
    encoding: 'utf8', env: { PATH, HOME: home, USER: 'someone', ...env },
  });
}
const settings = (home, name = 'task-brain-agent') => fs.readFileSync(path.join(home, '.config', name, 'env'), 'utf8');

test('the installer asks for the owner on a first install', () => {
  const home = tmp();
  const r = install(home);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Set TB_DATA_OWNER/);
  assert.equal(fs.existsSync(path.join(home, '.config/task-brain-agent/env')), false);
});

test('the installer writes the owner, keeps it, and moves it with the clone', () => {
  const home = tmp();
  assert.equal(install(home, { TB_DATA_OWNER: 'first-owner' }).status, 0);
  assert.match(settings(home), /^TB_DATA_REPO=first-owner\/task-brain-data$/m);

  assert.equal(install(home).status, 0, 'no owner needed to update an install');
  assert.match(settings(home), /^TB_DATA_REPO=first-owner\/task-brain-data$/m);

  const clone = path.join(home, '.local/share/task-brain-agent/data-repo');
  execFileSync('git', ['init', '-q', clone]);
  execFileSync('git', ['-C', clone, 'remote', 'add', 'origin', 'git@github.com:first-owner/task-brain-data.git']);
  assert.equal(install(home, { TB_DATA_OWNER: 'second-owner' }).status, 0);
  assert.match(settings(home), /^TB_DATA_REPO=second-owner\/task-brain-data$/m);
  assert.match(settings(home), /^TB_CLAUDE_MODEL=sonnet$/m, 'the other settings stay');
  const url = execFileSync('git', ['-C', clone, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  assert.equal(url, 'git@github.com:second-owner/task-brain-data.git');
  const unit = fs.readFileSync(path.join(home, '.config/systemd/user/task-brain-agent.service'), 'utf8');
  assert.doesNotMatch(unit, /second-owner/, 'unit files do not repeat the owner');
});

test('the staging runner gets the staging data repo', () => {
  const home = tmp();
  assert.equal(install(home, { TB_DATA_OWNER: 'owner' }, ['--staging']).status, 0);
  assert.match(settings(home, 'task-brain-agent-staging'), /^TB_DATA_REPO=owner\/task-brain-data-staging$/m);
});

test('the runner stops with a clear error without TB_DATA_REPO', () => {
  const home = tmp();
  for (const value of [undefined, '/task-brain-data']) {
    const env = { PATH: process.env.PATH, HOME: home, TB_AGENT_HOME: home };
    if (value !== undefined) env.TB_DATA_REPO = value;
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/agent_runner.mjs'), '--dry-run'], { encoding: 'utf8', env });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /TB_DATA_REPO is not set/);
  }
});

/** The shell script of one step of the extract workflow. */
function stepScript(name) {
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/extract-week.yml'), 'utf8');
  const step = yml.slice(yml.indexOf(`- name: ${name}`));
  const block = step.slice(step.indexOf('run: |\n') + 7).split(/\n\s*\n/)[0];
  return block.replace(/^ {10}/gm, '');
}

test('the extract workflow takes the owner from a secret and says when it is missing', () => {
  const home = tmp();
  const log = path.join(home, 'git.log');
  const PATH = fakeBin(home, { git: `echo "$@" >> ${log}`, mkdir: 'exit 0' });
  const run = env => spawnSync('bash', ['-c', stepScript('Fetch private data repo')], { encoding: 'utf8', env: { PATH, ...env } });

  const missing = run({ DATA_REPO_TOKEN: 't', PUSH_REQUESTED: 'false' });
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /Set the repository secret DATA_REPO_OWNER/);
  assert.equal(fs.existsSync(log), false, 'nothing was cloned');

  assert.equal(run({ DATA_REPO_TOKEN: 't', PUSH_REQUESTED: 'false', DATA_REPO_OWNER: 'owner' }).status, 0);
  assert.match(fs.readFileSync(log, 'utf8'), /github\.com\/owner\/task-brain-data\.git/);
  assert.equal(run({ PUSH_REQUESTED: 'false' }).status, 0, 'without a token it still runs without data');
});
