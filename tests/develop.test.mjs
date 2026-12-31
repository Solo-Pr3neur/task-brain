import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { state, normalizeTask } from '../js/state.js';
import {
  responseTypesFor, addHypothesis, setLens, addResponse, editHypothesis, setHypothesisStatus, recordCheck,
  checksDue, saveReflection, ensureReflectionTask, isoWeek, sundayOf, applyDevelopPayload, ensureDevelop,
  normalizeResponse, skillToHypothesis, RESPONSE_TYPES, TRAIN_ENABLED, MAX_TRAIN,
  ensureTrainBlocks, budgetUse, setResponseStatus, setBudget, weekDays,
} from '../js/develop.js';
import { buildOrders, normalizeProgress, dojoOwnsReviews } from '../js/dojo.js';
import { recordOutcome } from '../js/outcome.js';
import { getPersistPayload, applyPersistPayload } from '../js/storage.js';
import { mergePayloads } from '../js/merge.js';

beforeEach(() => {
  state.tasks = [];
  state.skills = [];
  applyDevelopPayload({});
});

test('every response type is always offered, and training is never first without a capability lens', () => {
  const all = Object.keys(RESPONSE_TYPES).sort();
  for (const lens of [[], ['opportunity'], ['motivation'], ['capability'], ['capability', 'opportunity']]) {
    const order = responseTypesFor(lens);
    assert.deepEqual([...order].sort(), all, `all types for ${lens}`);
    assert.equal(order[order.length - 1], 'monitor', 'accept-and-monitor is always there, last');
  }
  assert.notEqual(responseTypesFor([])[0], 'train');
  assert.notEqual(responseTypesFor(['opportunity'])[0], 'train');
  assert.notEqual(responseTypesFor(['motivation'])[0], 'train');
  assert.deepEqual(responseTypesFor(['capability']).slice(0, 2), ['ask', 'train'], 'capability: ask for help, then train');
  assert.ok(responseTypesFor([]).indexOf('train') > responseTypesFor([]).indexOf('environment'));
});

test('an opportunity response creates a task in Shijin and confirms the hypothesis', () => {
  const h = addHypothesis({ text: 'Client calls drain me', area: { projectId: 'alfa', domain: 'ALFA', activity: 'communicate' } });
  setLens(h.id, ['opportunity', 'nonsense'], 'They run over, no agenda');
  assert.deepEqual(h.lens, ['opportunity']);
  const r = addResponse(h.id, { type: 'clarify', text: 'Agree an agenda and a hard stop', successText: 'Calls end on time' });
  assert.equal(h.status, 'confirmed');
  const t = state.tasks.find(x => x.id === r.taskIds[0]);
  assert.equal(t.name, 'Clarify: Agree an agenda and a hard stop');
  assert.equal(t.activity, 'communicate');
  assert.equal(t.projectId, 'alfa');
  assert.equal(t.developResponseId, r.id);
  assert.equal(r.success.text, 'Calls end on time');
});

test('recover plans breaks and delegate hands over the open tasks in the evidence', () => {
  state.tasks = [
    normalizeTask({ id: 'c1', name: 'Call A', draining: true }),
    normalizeTask({ id: 'c2', name: 'Call B', draining: true, done: true }),
  ];
  const h = addHypothesis({ text: 'Back-to-back calls', evidence: [{ kind: 'draining', summary: '2 draining', taskIds: ['c1', 'c2'] }] });
  const rec = addResponse(h.id, { type: 'recover' });
  assert.equal(state.tasks[0].recovery, 'planned');
  assert.equal(state.tasks[1].recovery, null, 'finished tasks are left alone');
  assert.deepEqual(rec.taskIds, ['c1']);
  const del = addResponse(h.id, { type: 'delegate', text: 'Calls', who: 'Maria' });
  assert.equal(state.tasks[0].assignee, 'person');
  assert.equal(state.tasks[0].delegateTo, 'Maria');
  assert.ok(del.taskIds.includes('c1'));
});

test('monitor creates nothing but a check', () => {
  const h = addHypothesis({ text: 'Cover letters feel pointless' });
  const r = addResponse(h.id, { type: 'monitor', checkAfter: '2026-01-01' });
  assert.deepEqual(r.taskIds, []);
  assert.equal(state.tasks.length, 0);
  assert.equal(checksDue('2026-12-12').length, 1);
});

/* ---------- slice 2: training, budget, Learn blocks, Dojo orders ---------- */

const WEEK = '2027-01-04'; // a Monday, so the whole week is ahead
const inWeek = (ymd, rid) => state.tasks.filter(t => t.developResponseId === rid && weekDays(ymd).includes(t.date));

test('a training gets its sessions as Learn blocks, once per week, one per day', () => {
  assert.equal(TRAIN_ENABLED, true);
  const h = addHypothesis({ text: 'I freeze on graph problems', area: { domain: 'Personal' } });
  setLens(h.id, ['capability']);
  const r = addResponse(h.id, { type: 'train', text: 'Graph algorithms', track: 'knowledge', weeklyMinutes: 120, sessions: 3 });
  assert.equal(r.track, 'knowledge');
  ensureTrainBlocks(WEEK);
  ensureTrainBlocks(WEEK);
  const blocks = inWeek(WEEK, r.id);
  assert.equal(blocks.length, 3, 'idempotent');
  assert.equal(new Set(blocks.map(t => t.date)).size, 3, 'one per day');
  blocks.forEach(t => {
    assert.equal(t.activity, 'learn');
    assert.equal(t.duration, 40);
    assert.equal(t.start, null, 'the owner places them');
    assert.equal(t.name, 'Learn: Graph algorithms');
  });
});

test('late in the week only the days ahead get blocks', () => {
  const h = addHypothesis({ text: 'x' });
  const r = addResponse(h.id, { type: 'train', text: 'SQL', weeklyMinutes: 60, sessions: 3 });
  ensureTrainBlocks('2027-01-09'); // Saturday
  assert.equal(inWeek('2027-01-09', r.id).length, 2, 'Saturday and Sunday only');
});

test('at most three trainings at once, and ending one removes its future blocks', () => {
  const h = addHypothesis({ text: 'x' });
  const rs = Array.from({ length: MAX_TRAIN }, (_, i) => addResponse(h.id, { type: 'train', text: 't' + i, weeklyMinutes: 30, sessions: 1 }));
  assert.ok(rs.every(Boolean));
  assert.equal(addResponse(h.id, { type: 'train', text: 'one more' }), null);
  ensureTrainBlocks(WEEK);
  const done = inWeek(WEEK, rs[0].id)[0];
  ensureTrainBlocks('2027-01-11');
  inWeek('2027-01-11', rs[0].id)[0].done = true;
  setResponseStatus(rs[0].id, 'dropped');
  assert.equal(state.tasks.filter(t => t.developResponseId === rs[0].id && !t.done).length, 0);
  assert.equal(state.tasks.filter(t => t.developResponseId === rs[0].id && t.done).length, 1, 'done blocks stay as history');
  assert.ok(done);
});

test('the budget meter shows planned and done minutes per track against the split', () => {
  setBudget({ weeklyMinutes: 480, split: { knowledge: 50, dev: 30, business: 20 } });
  const h = addHypothesis({ text: 'x' });
  const r = addResponse(h.id, { type: 'train', text: 'DSA', track: 'knowledge', weeklyMinutes: 180, sessions: 2 });
  ensureTrainBlocks(WEEK);
  inWeek(WEEK, r.id)[0].done = true;
  const use = Object.fromEntries(budgetUse(WEEK).map(u => [u.track, u]));
  assert.deepEqual(use.knowledge, { track: 'knowledge', budget: 240, planned: 180, done: 90 });
  assert.equal(use.dev.budget, 144);
  assert.equal(use.business.planned, 0);
});

test('dojo/orders.json carries only training responses', () => {
  const h = addHypothesis({ text: 'Prep slips behind client work' });
  setLens(h.id, ['capability'], 'Never learned DP properly');
  addResponse(h.id, { type: 'environment', text: 'Fixed prep blocks' });
  addResponse(h.id, { type: 'ask', text: 'Mock interview' });
  const r = addResponse(h.id, { type: 'train', text: 'Dynamic programming', track: 'knowledge', weeklyMinutes: 90, sessions: 2, successText: 'Solve medium DP in 30 min' });
  ensureTrainBlocks(WEEK);
  const o = buildOrders(state);
  assert.equal(o.version, 1);
  assert.equal(o.orders.length, 1);
  const order = o.orders[0];
  assert.equal(order.id, r.id);
  assert.equal(order.gap, 'Dynamic programming');
  assert.equal(order.lensNote, 'Never learned DP properly');
  assert.equal(order.success.text, 'Solve medium DP in 30 min');
  assert.ok(order.blocks.length >= 2);
  assert.ok(order.blocks.every(b => 'taskId' in b && 'done' in b));
  assert.deepEqual(buildOrders(state), o, 'same state, same file');
  setResponseStatus(r.id, 'closed');
  assert.equal(buildOrders(state).orders.length, 0);
});

/* ---------- slice 3: Dojo progress ---------- */

test('progress.json is read defensively, and once it exists Dojo owns the reviews', () => {
  assert.equal(normalizeProgress(null), null);
  assert.equal(normalizeProgress({ version: 1 }), null);
  const p = normalizeProgress({ version: 1, updatedAt: 'x', orders: { r1: { sessions: [{ date: '2027-01-04', minutes: '45' }, null], status: 'weird' } } });
  assert.deepEqual(p.orders.r1, { sessions: [{ date: '2027-01-04', minutes: 45 }] });
  const linked = { developResponseId: 'r1', activity: 'learn' };
  state.dojoProgress = null;
  assert.equal(dojoOwnsReviews(linked), false);
  state.dojoProgress = p;
  assert.equal(dojoOwnsReviews(linked), true);
  assert.equal(dojoOwnsReviews({ activity: 'learn' }), false, 'other learning keeps Shijin reviews');
  state.dojoProgress = null;
});

/* ---------- slice 4: length tap, createdAt ---------- */

test('the outcome keeps the owner\'s length answer, even without a result', () => {
  state.tasks = [normalizeTask({ id: 'a', name: 'Interview: Acme', duration: 60 })];
  recordOutcome('a', { length: 'longer' });
  assert.deepEqual(state.tasks[0].outcome, { result: null, note: '', length: 'longer' });
  assert.equal(normalizeTask({ id: 'b', name: 'b', outcome: { result: 'planned', length: 'forever' } }).outcome.length, undefined);
});

test('a check records the owner verdict and the numbers, and can close the response', () => {
  const h = addHypothesis({ text: 'x', area: { projectId: 'p', activity: 'act' } });
  const r = addResponse(h.id, { type: 'monitor' });
  const c = recordCheck(r.id, { verdict: 'better', note: 'calmer', next: 'close' });
  assert.equal(c.ownerVerdict, 'better');
  assert.equal(c.baseline, 0);
  assert.equal(c.current, 0);
  assert.equal(r.status, 'closed');
});

test('editing keeps the first wording; rejecting keeps the reason', () => {
  const h = addHypothesis({ text: 'I am bad at system design' });
  editHypothesis(h.id, 'I have not practised system design out loud');
  editHypothesis(h.id, 'I have not practised system design out loud, under time');
  assert.equal(h.originalText, 'I am bad at system design');
  setHypothesisStatus(h.id, 'rejected', 'One bad interview');
  assert.equal(h.rejectReason, 'One bad interview');
});

test('Sunday reflection: one task on the coming Sunday, ticked off by writing the reflection', () => {
  assert.equal(ensureReflectionTask('2026-12-09'), null, 'off by default');
  state.developSettings.sundayReflection = true;
  const t = ensureReflectionTask('2026-12-09');
  assert.equal(t.date, '2026-12-13');
  assert.equal(t.duration, 10);
  assert.equal(ensureReflectionTask('2026-12-10'), t, 'no second task');
  saveReflection(isoWeek('2026-12-13'), { hard: 'Mock interview', draining: '', outOfDepth: 'Graphs' });
  assert.equal(t.done, true);
  assert.equal(isoWeek('2026-12-13'), '2026-W50');
  assert.equal(sundayOf('2026-12-13'), '2026-12-13');
});

test('a legacy skill becomes an open hypothesis with no lens', () => {
  state.skills = [{ id: 'sk1', name: 'Docker' }];
  const h = skillToHypothesis('sk1');
  assert.equal(h.source, 'legacy-skill');
  assert.deepEqual(h.lens, []);
  assert.equal(h.status, 'open');
});

test('v16 data loads with empty Develop and keeps skills; the current version round-trips', () => {
  applyPersistPayload({ version: 16, tasks: [], skills: [{ id: 's', name: 'SQL', utility: 'high', timeToLearn: 'low' }] });
  assert.deepEqual(state.developHypotheses, []);
  assert.equal(state.developSettings.weeklyMinutes, 480);
  assert.equal(state.skills.length, 1);
  ensureDevelop();
  addHypothesis({ text: 'Interview nerves' });
  const p = getPersistPayload();
  assert.equal(p.version, 21);
  applyPersistPayload(JSON.parse(JSON.stringify(p)));
  assert.equal(state.developHypotheses[0].text, 'Interview nerves');
});

test('v17 tasks load with createdAt unknown; new tasks get one', () => {
  applyPersistPayload({ version: 17, tasks: [{ id: 'old', name: 'Old task' }] });
  assert.equal(state.tasks[0].createdAt, null);
  const h = addHypothesis({ text: 'x' });
  const r = addResponse(h.id, { type: 'ask', text: 'a mentor' });
  assert.match(state.tasks.find(t => t.id === r.taskIds[0]).createdAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('two devices adding hypotheses merge without losing either', () => {
  const base = { version: 17, tasks: [], developHypotheses: [], developResponses: [], developChecks: [], developReflections: [] };
  const a = { ...base, developHypotheses: [{ id: 'h1', text: 'From phone', updatedAt: '2026-12-12T10:00:00Z' }] };
  const b = { ...base, developHypotheses: [{ id: 'h2', text: 'From desktop', updatedAt: '2026-12-12T11:00:00Z' }] };
  const m = mergePayloads(a, b);
  assert.deepEqual(m.developHypotheses.map(h => h.id).sort(), ['h1', 'h2']);
});

test('unknown response types are dropped on load', () => {
  assert.equal(normalizeResponse({ type: 'fix-yourself' }), null);
});
