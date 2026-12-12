import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { state, normalizeTask } from '../js/state.js';
import {
  responseTypesFor, addHypothesis, setLens, addResponse, editHypothesis, setHypothesisStatus, recordCheck,
  checksDue, saveReflection, ensureReflectionTask, isoWeek, sundayOf, applyDevelopPayload, ensureDevelop,
  normalizeResponse, skillToHypothesis, RESPONSE_TYPES, TRAIN_ENABLED,
} from '../js/develop.js';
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

test('monitor creates nothing but a check; training waits for Dojo', () => {
  const h = addHypothesis({ text: 'Cover letters feel pointless' });
  const r = addResponse(h.id, { type: 'monitor', checkAfter: '2026-01-01' });
  assert.deepEqual(r.taskIds, []);
  assert.equal(state.tasks.length, 0);
  assert.equal(TRAIN_ENABLED, false);
  assert.equal(addResponse(h.id, { type: 'train', text: 'DSA' }), null);
  assert.equal(checksDue('2026-12-12').length, 1);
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

test('v16 data loads with empty Develop and keeps skills; v17 round-trips', () => {
  applyPersistPayload({ version: 16, tasks: [], skills: [{ id: 's', name: 'SQL', utility: 'high', timeToLearn: 'low' }] });
  assert.deepEqual(state.developHypotheses, []);
  assert.equal(state.developSettings.weeklyMinutes, 480);
  assert.equal(state.skills.length, 1);
  ensureDevelop();
  addHypothesis({ text: 'Interview nerves' });
  const p = getPersistPayload();
  assert.equal(p.version, 17);
  applyPersistPayload(JSON.parse(JSON.stringify(p)));
  assert.equal(state.developHypotheses[0].text, 'Interview nerves');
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
