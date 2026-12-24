import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, checkRepos, resetStaging, EMPTY_RESULTS, DATA_PATH } from '../scripts/reset_staging.mjs';
import { RESULTS_PATH } from '../js/agent-core.js';

const PROD = 'someone/task-brain-data';
const STAGING = 'someone/task-brain-data-staging';

function fakeStore(files) {
  const writes = [];
  return {
    writes,
    readText: (repo, p) => files[`${repo}/${p}`] ?? null,
    sha: (repo, p) => (files[`${repo}/${p}`] != null ? `sha-${p}` : null),
    put: (repo, p, content, message, sha) => { writes.push({ repo, p, content, sha }); files[`${repo}/${p}`] = content; },
  };
}

test('repos come from arguments or the environment, with no default', () => {
  assert.deepEqual(parseArgs(['--prod', PROD, '--staging', STAGING]), { prod: PROD, staging: STAGING, apply: false });
  assert.deepEqual(parseArgs(['--apply'], { TASK_BRAIN_PROD_REPO: PROD, TASK_BRAIN_STAGING_REPO: STAGING }),
    { prod: PROD, staging: STAGING, apply: true });
  assert.throws(() => checkRepos(parseArgs([])), /give both/);
  assert.throws(() => parseArgs(['--prod']), /needs a value/);
  assert.throws(() => parseArgs(['--force']), /unknown argument/);
});

test('refuses to write to the production data repo', () => {
  assert.throws(() => checkRepos({ prod: STAGING, staging: PROD }), /production data repo/);
  assert.throws(() => checkRepos({ prod: PROD, staging: 'other/Task-Brain-Data' }), /production data repo/);
  assert.throws(() => checkRepos({ prod: STAGING, staging: STAGING }), /same repo/);
  assert.throws(() => checkRepos({ prod: PROD, staging: 'not a repo' }), /owner\/repo/);
  const store = fakeStore({ [`${STAGING}/${DATA_PATH}`]: '{"tasks":[]}' });
  assert.throws(() => resetStaging({ prod: STAGING, staging: PROD, apply: true }, store, () => {}));
  assert.equal(store.writes.length, 0);
});

test('dry run reports both files and writes nothing', () => {
  const store = fakeStore({
    [`${PROD}/${DATA_PATH}`]: '{"tasks":[1,2]}',
    [`${STAGING}/${DATA_PATH}`]: '{"tasks":[9]}',
    [`${STAGING}/${RESULTS_PATH}`]: '{"version":1,"runs":[{"id":"r"}]}',
  });
  const lines = [];
  const steps = resetStaging({ prod: PROD, staging: STAGING }, store, l => lines.push(l));
  assert.equal(store.writes.length, 0);
  assert.deepEqual(steps.map(s => s.path), [DATA_PATH, RESULTS_PATH]);
  assert.match(lines.join('\n'), /would write .*data\.json[\s\S]*would write .*results\.json[\s\S]*Dry run/);
});

test('apply copies production data and empties results; a second run changes nothing', () => {
  const store = fakeStore({
    [`${PROD}/${DATA_PATH}`]: '{"tasks":[1,2]}',
    [`${STAGING}/${DATA_PATH}`]: '{"tasks":[9]}',
    [`${STAGING}/${RESULTS_PATH}`]: '{"version":1,"runs":[{"id":"r"}]}',
  });
  resetStaging({ prod: PROD, staging: STAGING, apply: true }, store, () => {});
  assert.deepEqual(store.writes.map(w => [w.repo, w.p, w.sha]),
    [[STAGING, DATA_PATH, 'sha-data.json'], [STAGING, RESULTS_PATH, `sha-${RESULTS_PATH}`]]);
  assert.equal(store.readText(STAGING, DATA_PATH), '{"tasks":[1,2]}');
  assert.equal(store.readText(STAGING, RESULTS_PATH), EMPTY_RESULTS);
  assert.ok(store.writes.every(w => w.repo === STAGING));
  resetStaging({ prod: PROD, staging: STAGING, apply: true }, store, () => {});
  assert.equal(store.writes.length, 2);
});

test('a missing or broken production data.json stops before any write', () => {
  const empty = fakeStore({});
  assert.throws(() => resetStaging({ prod: PROD, staging: STAGING, apply: true }, empty, () => {}), /has no data\.json/);
  const broken = fakeStore({ [`${PROD}/${DATA_PATH}`]: '{not json' });
  assert.throws(() => resetStaging({ prod: PROD, staging: STAGING, apply: true }, broken, () => {}));
  assert.equal(broken.writes.length, 0);
});
