import { test } from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser stand-ins so the real sync/storage modules run in Node.
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.document = { getElementById: () => null };

const { state, normalizeTask, seedYearRhythm } = await import('../js/state.js');
const { save, getPersistPayload, applyPersistPayload } = await import('../js/storage.js');
const { ghPush, ghConnected } = await import('../js/sync.js');
const { deps } = await import('../js/deps.js');
const { isDirty, setDirty } = await import('../js/merge.js');

const enc = s => Buffer.from(s, 'utf8').toString('base64');
const dec = s => Buffer.from(s, 'base64').toString('utf8');

/** In-memory GitHub contents API. `onPut` runs before the PUT is answered. */
function fakeGithub(initial, onPut) {
  const remote = { sha: 'sha1', payload: initial, puts: 0 };
  globalThis.fetch = async (url, opts = {}) => {
    const res = (status, body) => new Response(JSON.stringify(body), { status });
    if ((opts.method || 'GET') === 'GET') {
      return res(200, { sha: remote.sha, content: enc(JSON.stringify(remote.payload)) });
    }
    if (onPut) await onPut(remote.puts);
    const body = JSON.parse(opts.body);
    if (body.sha !== remote.sha) return res(409, {});
    remote.payload = JSON.parse(dec(body.content));
    remote.sha = 'sha' + (2 + remote.puts++);
    return res(200, { content: { sha: remote.sha } });
  };
  return remote;
}

function connect() {
  store.set('tb-gh-token', 'x'); store.set('tb-gh-owner', 'me'); store.set('tb-gh-repo', 'data');
  deps.ghConnected = ghConnected;
  deps.ghPush = ghPush;
  state.syncGate = 'ready';
}

test('edits made while a push is in flight stay dirty and get pushed next', async () => {
  connect();
  const first = { version: 11, tasks: [normalizeTask({ id: 'a', name: 'A' })], yearRhythm: seedYearRhythm('2026-01-05') };
  applyPersistPayload(first);
  state.fileSha = 'sha1';
  setDirty(false);

  state.tasks[0].name = 'A edited before push';
  save();
  clearTimeout(state.ghPushTimer);
  assert.equal(isDirty(), true);

  // The user keeps typing while the first PUT is still in flight.
  const remote = fakeGithub(first, async n => {
    if (n === 0) { state.tasks[0].name = 'A edited during push'; save(); clearTimeout(state.ghPushTimer); }
  });
  await ghPush({ quiet: true });

  assert.equal(remote.payload.tasks[0].name, 'A edited before push', 'first push carried the old edit');
  assert.equal(isDirty(), true, 'newer edit is not on GitHub, so the flag must stay set');

  // The follow-up push that ghPush scheduled.
  await new Promise(r => setTimeout(r, 20));
  assert.equal(remote.payload.tasks[0].name, 'A edited during push');
  assert.equal(isDirty(), false);
  clearTimeout(state.ghPushTimer);
});

test('a startup roll-forward counts as a local edit', () => {
  connect();
  setDirty(false);
  const past = new Date(); past.setDate(past.getDate() - 14);
  const ymd = `${past.getFullYear()}-${String(past.getMonth() + 1).padStart(2, '0')}-${String(past.getDate()).padStart(2, '0')}`;
  applyPersistPayload({
    version: 11,
    tasks: [{ id: 'late', name: 'Overdue', date: ymd, start: '10:00' }],
    yearRhythm: seedYearRhythm('2026-01-05'),
  });
  const t = getPersistPayload().tasks[0];
  assert.deepEqual(t.missed, [ymd], 'missed date recorded');
  assert.ok(t.date > ymd, 'moved forward');
  assert.ok(t.updatedAt, 'stamped, so a merge keeps it');
  assert.equal(isDirty(), true, 'dirty, so the next pull merges instead of replacing');
});

test('a new device never pushes its default rhythm over the real one', async () => {
  const { mergePayloads, markClean, stampChanges } = await import('../js/merge.js');
  store.clear();
  const { load } = await import('../js/storage.js');
  state.yearRhythm = null; state.tasks = [];
  load();                                  // nothing saved: seeds the default rhythm
  markClean(getPersistPayload());          // what app.js does after start-up seeding
  state.tasks.push(normalizeTask({ id: 'n', name: 'First real edit' }));
  stampChanges(getPersistPayload());
  const local = getPersistPayload();
  const remote = { version: 8, tasks: [], yearRhythm: { ...seedYearRhythm('2025-12-29'), cycles: [{ startDay: 70 }, { startDay: 161 }, { startDay: 252 }, { startDay: 343 }] } };
  const merged = mergePayloads(local, remote);
  assert.equal(merged.yearRhythm.yearStartMonday, '2025-12-29', 'real rhythm kept');
  assert.equal(merged.yearRhythm.cycles[0].startDay, 70);
  assert.deepEqual(merged.tasks.map(t => t.name), ['First real edit'], 'the real edit still merges in');
});

test('edits made before sync is connected still count as unsynced', () => {
  store.clear();                           // no token: local-only mode
  state.syncGate = 'local';
  applyPersistPayload({ version: 11, tasks: [normalizeTask({ id: 'o', name: 'Offline' })], yearRhythm: seedYearRhythm('2026-01-05') });
  setDirty(false);
  state.tasks[0].name = 'Offline edit';
  save();
  clearTimeout(state.ghPushTimer);
  assert.equal(isDirty(), true, 'the first pull after connecting must merge, not replace');
});

test('only the production site may use the real data repo', async () => {
  const S = await import('../js/sync.js');
  assert.equal(S.defaultDataRepo('shijin.anastasov.eu'), 'task-brain-data');
  assert.equal(S.defaultDataRepo('someone.github.io'), 'task-brain-data-staging', 'a github.io host is not production');
  assert.equal(S.defaultDataRepo('task-brain-git-staging-rumi-shamzs-projects.vercel.app'), 'task-brain-data-staging');
  assert.equal(S.defaultDataRepo('localhost'), 'task-brain-data-staging');
  assert.equal(S.allowedRepo('task-brain-data', 'localhost'), 'task-brain-data-staging');
  assert.equal(S.allowedRepo('Task-Brain-Data', 'staging.example'), 'task-brain-data-staging');
  assert.equal(S.allowedRepo('task-brain-data', 'shijin.anastasov.eu'), 'task-brain-data');
  assert.equal(S.allowedRepo('task-brain-data', 'someone.github.io'), 'task-brain-data-staging');
  assert.equal(S.allowedRepo('task-brain', 'shijin.anastasov.eu'), 'task-brain-data');
  assert.equal(S.allowedRepo('my-other-repo', 'localhost'), 'my-other-repo');
});

test('checking a task off records when, and un-checking records that too', async () => {
  const { setTaskDone } = await import('../js/state.js');
  const t = normalizeTask({ id: 'x', name: 'X' });
  assert.equal(t.doneAt, null);
  assert.equal(setTaskDone(t, true, '2026-10-29T10:00:00Z'), true);
  assert.deepEqual([t.done, t.status, t.doneAt, t.doneChangedAt], [true, 'done', '2026-10-29T10:00:00Z', '2026-10-29T10:00:00Z']);
  assert.equal(setTaskDone(t, true, '2026-10-29T11:00:00Z'), false, 'no change, no new stamp');
  setTaskDone(t, false, '2026-10-29T12:00:00Z');
  assert.deepEqual([t.done, t.status, t.doneAt, t.doneChangedAt], [false, 'todo', null, '2026-10-29T12:00:00Z']);
});

test('a device with a saved owner keeps syncing', async () => {
  const S = await import('../js/sync.js');
  store.clear();
  store.set('tb-gh-token', 'x'); store.set('tb-gh-owner', 'Saved-Owner'); store.set('tb-gh-repo', 'data');
  state.syncGate = 'local';
  setDirty(false);
  fakeGithub({ version: 11, tasks: [normalizeTask({ id: 'r', name: 'Remote' })], yearRhythm: seedYearRhythm('2026-01-05') });
  const api = globalThis.fetch;
  const urls = [];
  globalThis.fetch = (url, opts) => { urls.push(url); return api(url, opts); };

  const res = await S.bootSync();

  assert.equal(res.ok, true);
  assert.equal(S.needsOwner(), false);
  assert.equal(store.get('tb-gh-owner'), 'Saved-Owner');
  assert.match(urls[0], /\/repos\/Saved-Owner\/data\/contents\/data\.json$/);
  assert.equal(state.tasks[0].name, 'Remote');
});

test('a device with no saved owner is asked for it and loses nothing', async () => {
  const S = await import('../js/sync.js');
  store.clear();
  store.set('tb-gh-token', 'x'); store.set('tb-gh-repo', 'data');
  state.syncGate = 'local';
  applyPersistPayload({ version: 11, tasks: [normalizeTask({ id: 'l', name: 'Only on this device' })], yearRhythm: seedYearRhythm('2026-01-05') });
  setDirty(false);                         // as after its last save through the old built-in owner

  const el = () => ({ value: '', textContent: '', className: '', style: { display: 'none' } });
  const page = Object.fromEntries(['sync-panel', 'sync-msg', 'sync-status', 'su-token', 'su-owner', 'su-repo'].map(id => [id, el()]));
  const noPage = globalThis.document;
  globalThis.document = { getElementById: id => page[id] || null };
  try {
    let calls = 0;
    globalThis.fetch = async () => { calls++; throw new Error('must not call GitHub without an owner'); };

    const boot = await S.bootSync();

    assert.equal(boot.reason, 'no-owner');
    assert.equal(calls, 0);
    assert.equal(S.ghCfg().owner, '', 'no built-in owner');
    assert.equal(page['sync-panel'].style.display, 'block', 'the sync panel opens');
    assert.equal(page['sync-msg'].textContent, S.OWNER_NEEDED_MSG);
    assert.equal(page['sync-status'].textContent, 'Owner needed');
    assert.equal(page['su-token'].value, 'x', 'the token is kept');
    assert.equal(state.tasks[0].name, 'Only on this device');

    const remote = fakeGithub({ version: 11, tasks: [normalizeTask({ id: 'r', name: 'Remote' })], yearRhythm: seedYearRhythm('2026-01-05') });
    page['su-owner'].value = 'me';
    S.ghConnect();
    await new Promise(r => setTimeout(r, 20));

    const both = ['Only on this device', 'Remote'];
    assert.deepEqual(state.tasks.map(t => t.name).sort(), both, 'merged, not replaced');
    assert.deepEqual(remote.payload.tasks.map(t => t.name).sort(), both, 'and saved back');
    assert.equal(isDirty(), false);
  } finally {
    globalThis.document = noPage;
    clearTimeout(state.ghPushTimer);
  }
});
