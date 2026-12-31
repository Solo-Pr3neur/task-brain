import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} };
globalThis.window = { addEventListener() {} };
const { state, paintYear, seedYearRhythm, normalizeRhythm } = await import('../js/state.js');
const { load, save, getPersistPayload, applyPersistPayload } = await import('../js/storage.js');
const { ensureProjectsMigrated } = await import('../js/projects.js');
const { markClean, mergePayloads } = await import('../js/merge.js');
const { allDomains } = await import('../js/domains.js');
const { upgradePayload } = await import('../js/upgrade.js');
const { applyStart, weekProblem } = await import('../js/start.js');
const { setPlannedRest, resetYearSeed } = await import('../js/year.js');
const { dayBlocks } = await import('../js/blocks.js');
const { deps } = await import('../js/deps.js');

const clone = v => JSON.parse(JSON.stringify(v));
const labels = () => allDomains().map(d => d.label);
const kinds = () => new Set(paintYear(state.yearRhythm).map(c => c.kind));
const WEEK = { startWeekday: 0, startHour: 10, endWeekday: 3, endHour: 16 };
const boot = () => {
  Object.assign(state, { tasks: [], notes: [], projects: [], customProjects: [], tombstones: [], settingsUpdatedAt: null });
  const isNew = load(); ensureProjectsMigrated(); markClean(getPersistPayload()); return isNew;
};
beforeEach(() => { store.clear(); deps.save = save; deps.renderYear = () => {}; });

test('a new plan has an empty year, no blocks, and a plain work week', () => {
  assert.equal(boot(), true);
  assert.deepEqual([...kinds()].sort(), ['free', 'work']);
  assert.deepEqual(dayBlocks(), []);
  save();
  assert.equal(boot(), false, 'the second visit is not a first one');
  assert.deepEqual([...kinds()].sort(), ['free', 'work']);
  assert.deepEqual(dayBlocks(), []);
});

test('the answers become domains, the work week and tasks', () => {
  boot();
  applyStart({ domains: ['Family', 'Градина'], week: WEEK, mind: '- Call the dentist\n\n2. Plan the birthday' });
  assert.deepEqual(labels(), ['Family', 'Градина', 'Personal']);
  for (const s of ['long', 'short']) assert.deepEqual({ ...state.yearRhythm.workSchedule[s], months: 0 }, { ...WEEK, months: 0 });
  assert.deepEqual(state.tasks.map(t => t.name), ['Call the dentist', 'Plan the birthday']);
  boot();
  assert.deepEqual(labels(), ['Family', 'Градина', 'Personal'], 'after a reload');
  assert.equal(state.tasks.length, 2);
});

test('connecting to an existing plan later: its year, week and domains win, and the new tasks come along', () => {
  const remote = upgradePayload({ version: 20, tasks: [{ id: 'r', name: 'r', domain: 'Work' }], settingsUpdatedAt: '2026-10-01T00:00:00.000Z',
    customDomains: [{ id: 'Work', label: 'Studio', updatedAt: '2026-10-01T00:00:00.000Z' }, { id: 'Personal', label: 'Personal' }],
    yearRhythm: { ...seedYearRhythm('2026-01-05'), dayBlocks: [{ id: 'b', name: 'Choir', weekdays: [1], startMin: 600, endMin: 660, rule: 'event' }] } });
  boot();
  applyStart({ domains: ['Family'], week: WEEK, mind: 'New here' });
  const local = clone(getPersistPayload());
  assert.equal(local.tombstones.length, 0, 'leaving Work out is not a deletion');
  applyPersistPayload(mergePayloads(local, remote));
  assert.deepEqual(state.tasks.map(t => t.name).sort(), ['New here', 'r']);
  assert.ok(labels().includes('Studio'));
  assert.ok(kinds().has('deepRest'));
  assert.equal(state.yearRhythm.workSchedule.long.startHour, 12);
  assert.deepEqual(dayBlocks().map(b => b.name), ['Choir']);
});

test('the example year can be tried and taken out again', () => {
  boot();
  setPlannedRest(true);
  assert.ok(kinds().has('fast') && kinds().has('vacation') && kinds().has('deepRest'));
  boot();
  assert.ok(kinds().has('deepRest'), 'saved');
  setPlannedRest(false);
  boot();
  assert.ok(!kinds().has('deepRest'));
  state.yearRhythm.dayBlocks = [{ id: 'mine' }];
  resetYearSeed();
  assert.deepEqual([kinds().has('deepRest'), dayBlocks().length], [false, 1], 'a reset keeps the choice and the recurring events');
});

test('plans from before version 21 keep their planned rest and blocks', () => {
  const old = { version: 20, tasks: [], customDomains: [{ id: 'Personal', label: 'Personal' }], yearRhythm: { ...seedYearRhythm('2026-01-05'), dayBlocks: [] } };
  const before = clone(old);
  const up = upgradePayload(old);
  assert.deepEqual(old, before, 'the input is not changed');
  assert.equal(up.version, 21);
  assert.equal(normalizeRhythm(up.yearRhythm).plannedRest, undefined);
  assert.deepEqual(up.yearRhythm.dayBlocks.map(b => b.name), ['Deep work', 'Training']);
  assert.equal(upgradePayload(up), up);
  const one = { id: 'x', name: 'X' };
  assert.deepEqual(upgradePayload({ ...old, yearRhythm: { ...old.yearRhythm, dayBlocks: [one] } }).yearRhythm.dayBlocks, [one]);
});

test('a work week has to stop after it starts', () => {
  assert.equal(weekProblem(WEEK), '');
  assert.match(weekProblem({ startWeekday: 4, startHour: 9, endWeekday: 0, endHour: 17 }), /after/);
  assert.match(weekProblem({ startWeekday: 1, startHour: 9, endWeekday: 1, endHour: 9 }), /after/);
});
