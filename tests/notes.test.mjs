import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} };
const { state } = await import('../js/state.js');
const { deps } = await import('../js/deps.js');
const { save, getPersistPayload, applyPersistPayload } = await import('../js/storage.js');
const { mergePayloads } = await import('../js/merge.js');
const notes = await import('../js/notes.js');
const { ghPush, ghPull, ghConnected } = await import('../js/sync.js');

deps.save = save; deps.render = deps.renderDashboard = () => {};
const clone = v => JSON.parse(JSON.stringify(v));

test('older data loads without notes; notes round-trip and merge between devices', () => {
  applyPersistPayload({ version: 18, tasks: [] });
  assert.deepEqual(state.notes, []);
  const n = notes.addNote('  First thought  ');
  assert.equal(notes.addNote('   '), null);
  const here = clone(getPersistPayload());
  assert.equal(here.version, 19);
  assert.equal(here.notes[0].text, 'First thought');
  assert.ok(here.notes[0].updatedAt);
  const there = clone(here);
  there.notes = [{ id: 'other', text: 'From the phone', projectId: null, createdAt: null, updatedAt: '2026-12-31T10:00:00.000Z' }];
  assert.deepEqual(mergePayloads(here, there).notes.map(x => x.text).sort(), ['First thought', 'From the phone']);
  notes.noteDelete(n.id);
  assert.deepEqual(mergePayloads(getPersistPayload(), here).notes, [], 'a deleted note stays deleted');
  notes.noteUndoDelete();
  assert.equal(state.notes[0].text, 'First thought');
});

test('a note becomes a task: first line the name, the rest the note, with its project', () => {
  applyPersistPayload({ version: 19, tasks: [], projects: [{ id: 'web', name: 'Website', domains: ['Dev'], status: 'active' }], notes: [{ id: 'n', text: 'Redo the header\nToo tall on phones', projectId: 'web' }] });
  notes.noteMakeTask('n');
  assert.equal(state.notes.length, 0);
  const t = state.tasks[0];
  assert.deepEqual([t.name, t.note, t.projectId, t.domain, t.triaged], ['Redo the header', 'Too tall on phones', 'web', 'Dev', false]);
  const long = notes.noteToTaskFields('x'.repeat(200));
  assert.equal(long.name.length, 120);
  assert.equal(long.note.length, 200, 'nothing of a long line is lost');
});

test('a note added to a task goes under what is already there', () => {
  applyPersistPayload({ version: 19, tasks: [{ id: 't', name: 'T', note: 'before' }], notes: [{ id: 'n', text: 'after' }] });
  notes.noteAddToTask('n', '');
  assert.equal(state.notes.length, 1, 'no task picked: nothing happens');
  notes.noteAddToTask('n', 't');
  assert.equal(state.tasks[0].note, 'before\n\nafter');
  assert.equal(state.notes.length, 0);
});

test('the app never writes over data saved by a newer version', async () => {
  store.set('tb-gh-token', 'x'); store.set('tb-gh-owner', 'me'); store.set('tb-gh-repo', 'data');
  deps.ghConnected = ghConnected;
  let puts = 0;
  globalThis.fetch = async (url, o = {}) => {
    if (o.method === 'PUT') { puts++; return new Response('{}', { status: 200 }); }
    const payload = { version: 99, tasks: [{ id: 'new', name: 'From the future' }] };
    return new Response(JSON.stringify({ sha: 's9', content: Buffer.from(JSON.stringify(payload)).toString('base64') }), { status: 200 });
  };
  const mine = state.tasks.map(t => t.name);
  state.syncGate = 'ready';
  await ghPush({ quiet: true });
  assert.equal(state.syncGate, 'blocked');
  assert.equal((await ghPull()).ok, false);
  assert.equal(puts, 0);
  assert.deepEqual(state.tasks.map(t => t.name), mine, 'what is on this device stays');
});
