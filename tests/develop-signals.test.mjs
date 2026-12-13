import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSignals, signalSummary, coverageNote, areaKey, MIN_TIMED } from '../js/develop-signals.js';

const TODAY = '2026-12-12';
const base = { activity: 'act', duration: 30, done: false, missed: [], deferred: [], trackedMs: 0 };
const task = (o) => ({ ...base, ...o });
const groupOf = (r, projectId, activity = 'act') => r.groups.find(g => g.key === areaKey({ projectId, activity }));

test('slips count per missed day inside the window; older ones drop out', () => {
  const r = computeSignals([
    task({ id: 'a', projectId: 'jobs', missed: ['2026-12-01', '2026-12-08', '2026-10-01'] }),
  ], { today: TODAY });
  assert.equal(r.from, '2026-11-15');
  assert.equal(groupOf(r, 'jobs').counts.slip, 2);
});

test('one deferral is prioritising, two or more is a signal', () => {
  const r = computeSignals([
    task({ id: 'once', projectId: 'p', deferred: ['2026-12-01'] }),
    task({ id: 'twice', projectId: 'p', deferred: ['2026-11-20', '2026-12-05'] }),
  ], { today: TODAY });
  const g = groupOf(r, 'p');
  assert.equal(g.counts.redefer, 1);
  assert.deepEqual(g.taskIds.redefer, ['twice']);
});

test('failed and partial outcomes on finished tasks, dated by doneAt', () => {
  const r = computeSignals([
    task({ id: 'f', projectId: 'jobs', done: true, doneAt: '2026-12-10T10:00:00Z', outcome: { result: 'failed', note: '' } }),
    task({ id: 'p', projectId: 'jobs', done: true, doneAt: '2026-12-11T10:00:00Z', outcome: { result: 'partial', note: '' } }),
    task({ id: 'ok', projectId: 'jobs', done: true, doneAt: '2026-12-11T10:00:00Z', outcome: { result: 'planned', note: '' } }),
    task({ id: 'old', projectId: 'jobs', done: true, doneAt: '2026-09-01T10:00:00Z', outcome: { result: 'failed', note: '' } }),
  ], { today: TODAY });
  const g = groupOf(r, 'jobs');
  assert.equal(g.counts.failed, 1);
  assert.equal(g.counts.partial, 1);
  assert.equal(g.done, 3);
  assert.equal(signalSummary(g), "1 didn't work · 1 partly done");
});

test('overruns stay hidden until enough tasks were timed, and the note says why', () => {
  const timed = (id, mins) => task({ id, projectId: 'dev', done: true, doneAt: '2026-12-10T10:00:00Z', duration: 30, trackedMs: mins * 60000 });
  const few = computeSignals([timed('a', 60), timed('b', 60), task({ id: 'c', projectId: 'dev', done: true, doneAt: '2026-12-10T10:00:00Z' })], { today: TODAY });
  const g1 = groupOf(few, 'dev');
  assert.equal(g1.counts.overrun, 0);
  assert.equal(g1.overrunShown, false);
  assert.match(coverageNote(g1), /2 of 3 finished tasks were timed or rated for length: too few/);

  const many = computeSignals(
    Array.from({ length: MIN_TIMED }, (_, i) => timed('t' + i, i < 3 ? 60 : 30)),
    { today: TODAY });
  const g2 = groupOf(many, 'dev');
  assert.equal(g2.overrunShown, true);
  assert.equal(g2.counts.overrun, 3, '60 min on a 30 min task is an overrun; 30 on 30 is not');
});

test('the owner\'s "Longer" counts as an overrun without a timer, and beats the timer', () => {
  const rated = (id, length, trackedMs = 0) => task({ id, projectId: 'dev', done: true, doneAt: '2026-12-10T10:00:00Z', duration: 30, trackedMs, outcome: { result: 'planned', note: '', length } });
  const r = computeSignals([
    rated('a', 'longer'), rated('b', 'longer'), rated('c', 'planned'), rated('d', 'shorter'),
    rated('e', 'planned', 90 * 60000), // the timer ran on, but the owner says as planned
  ], { today: TODAY });
  const g = groupOf(r, 'dev');
  assert.equal(g.timed, 5);
  assert.equal(g.overrunShown, true);
  assert.equal(g.counts.overrun, 2);
});

test('timer runs under five minutes do not count as timed', () => {
  const r = computeSignals([task({ id: 'a', projectId: 'x', done: true, doneAt: '2026-12-10T10:00:00Z', trackedMs: 60000 })], { today: TODAY });
  assert.equal(groupOf(r, 'x').timed, 0);
});

test('draining counts on open tasks in the window and on finished ones', () => {
  const r = computeSignals([
    task({ id: 'o', projectId: 'calls', activity: 'communicate', draining: true, date: '2026-12-09' }),
    task({ id: 'd', projectId: 'calls', activity: 'communicate', draining: true, done: true, doneAt: '2026-12-02T09:00:00Z' }),
  ], { today: TODAY });
  assert.equal(groupOf(r, 'calls', 'communicate').counts.draining, 2);
});

test('groups by project, else domain, and by activity; quiet groups with nothing finished are left out', () => {
  const r = computeSignals([
    task({ id: 'a', domain: 'Personal', missed: ['2026-12-01'] }),
    task({ id: 'b', projectId: 'jobs', activity: 'learn', missed: ['2026-12-01'] }),
    task({ id: 'c', projectId: 'quiet' }),
  ], { today: TODAY });
  assert.deepEqual(r.groups.map(g => g.key).sort(), ['domain:Personal|act', 'jobs|learn']);
});

test('backlog items without slips are ignored', () => {
  const r = computeSignals([task({ id: 's', status: 'someday', projectId: 'p', draining: true, date: '2026-12-10' })], { today: TODAY });
  assert.equal(r.groups.length, 0);
});
