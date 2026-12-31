import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.document = { getElementById: () => null, addEventListener: () => {} };
const { state } = await import('../js/state.js');
const { deps } = await import('../js/deps.js');
const { save, getPersistPayload, applyPersistPayload } = await import('../js/storage.js');
const { mergePayloads } = await import('../js/merge.js');
const { readCopy, combineCopy, replaceWithCopy } = await import('../js/copy.js');

deps.save = save;
const clone = v => JSON.parse(JSON.stringify(v));
const names = p => p.tasks.map(t => t.name).sort();
const T1 = '2026-12-01T10:00:00.000Z', T2 = '2026-12-02T10:00:00.000Z';
const plan = (tasks, extra) => ({ version: 18, tasks: tasks.map(t => ({ updatedAt: T1, ...t })), ...extra });

test('a copy survives the round trip, and other files are refused with a reason', () => {
  applyPersistPayload(plan([{ id: 'a', name: 'A', note: 'n' }]));
  assert.deepEqual(names(readCopy(JSON.stringify(getPersistPayload()))), ['A']);
  assert.throws(() => readCopy('nope'), /could not be read/);
  assert.throws(() => readCopy('{"items":[]}'), /not a Shijin copy/);
  assert.throws(() => readCopy('null'), /not a Shijin copy/);
  assert.throws(() => readCopy('{"version":999,"tasks":[]}'), /newer Shijin/);
});

test('combine keeps both sides and the newest version of a task', () => {
  applyPersistPayload(plan([{ id: 'a', name: 'A new', updatedAt: T2 }, { id: 'b', name: 'Only here' }]));
  combineCopy(plan([{ id: 'a', name: 'A old' }, { id: 'c', name: 'Only in copy' }]));
  assert.deepEqual(names(state), ['A new', 'Only here', 'Only in copy']);
});

test('replace wins on a synced device too: deleted tasks come back, newer ones go', () => {
  applyPersistPayload(plan([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]));
  const copy = clone(getPersistPayload());
  state.tasks = state.tasks.filter(t => t.id !== 'b');          // deleted later
  state.tasks[0].name = 'A changed';
  state.tasks.push({ ...clone(copy.tasks[0]), id: 'z', name: 'Added later' });
  save();
  const remote = clone(getPersistPayload());                    // what the other devices have
  assert.deepEqual(names(remote), ['A changed', 'Added later']);
  replaceWithCopy(copy);
  assert.deepEqual(names(state), ['A', 'B']);
  assert.deepEqual(names(mergePayloads(getPersistPayload(), remote)), ['A', 'B'], 'the next sync keeps it');
  // A deletion and an undo in the same millisecond carry the same time, and then the deletion wins.
  for (const t = Date.now(); Date.now() === t;);
  replaceWithCopy(remote);                                      // undo
  assert.deepEqual(names(state), ['A changed', 'Added later']);
  assert.deepEqual(names(mergePayloads(getPersistPayload(), remote)), ['A changed', 'Added later']);
});
