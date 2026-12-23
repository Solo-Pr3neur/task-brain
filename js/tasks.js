/** Tasks: the record shape, done and timer actions, tracked time. */
import { DEFAULT_DURATION, pad2 } from './time.js';
import { uid, state } from './state.js';
import { deps } from './deps.js';
import { normalizeAgentFields } from './agent-core.js';
import { stop, act } from './actions.js';

export function normalizeTask(t) {
  const done = !!t.done;
  let status = t.status || (done ? 'done' : 'todo');
  if (!['todo', 'done', 'someday'].includes(status)) status = done ? 'done' : 'todo';
  return {
    ...t,
    project: t.projectId || t.project || null,
    projectId: t.projectId || t.project || null,
    domain: t.domain ?? null,
    lane: t.activity || t.lane || null,
    activity: t.activity || t.lane || 'act',
    activitySource: t.activitySource === 'manual' || t.activitySource === 'block' || t.activitySource === 'rule'
      ? t.activitySource : null,
    blockId: t.blockId ? String(t.blockId) : null,
    replacesBlockId: t.replacesBlockId ? String(t.replacesBlockId) : null,
    start: t.start ?? null,
    interval: t.interval === 'start' || t.interval === 'mid' || t.interval === 'late' ? t.interval : null,
    duration: t.duration ?? DEFAULT_DURATION,
    date: t.date ?? null,
    subtasks: t.subtasks || [],
    draining: !!t.draining,
    // Break after a long task (js/recovery.js): null = suggested, 'planned', or 'skip'. Absent = suggested.
    recovery: t.recovery === 'planned' || t.recovery === 'skip' ? t.recovery : null,
    done: status === 'done' || done,
    status,
    // v12 → v13: when the task was finished, and when done was last switched either way (absent = unknown).
    doneAt: t.doneAt ? String(t.doneAt) : null,
    doneChangedAt: t.doneChangedAt ? String(t.doneChangedAt) : null,
    reviewAt: t.reviewAt || null,
    missed: Array.isArray(t.missed) ? [...new Set(t.missed.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d))))].sort() : [],
    // v13 → v14: days the task was deferred away from (js/defer.js; absent = never).
    deferred: Array.isArray(t.deferred) ? [...new Set(t.deferred.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d))))].sort() : [],
    // v15 → v16: the last missed day the owner already decided on (js/defer.js; absent = none).
    slipHandled: /^\d{4}-\d{2}-\d{2}$/.test(String(t.slipHandled || '')) ? String(t.slipHandled) : null,
    // v14 → v15: tasks it waits on, and what came out of it (js/outcome.js; absent = none).
    blockedBy: Array.isArray(t.blockedBy) ? [...new Set(t.blockedBy.map(String).filter(id => id && id !== String(t.id)))] : [],
    // v17 → v18: `length` is the owner's own "shorter / as planned / longer" (absent = not asked).
    outcome: t.outcome && typeof t.outcome === 'object'
      ? {
        result: ['planned', 'partial', 'failed'].includes(t.outcome.result) ? t.outcome.result : null,
        note: String(t.outcome.note || ''),
        ...(['shorter', 'planned', 'longer'].includes(t.outcome.length) ? { length: t.outcome.length } : {}),
      }
      : null,
    // v17 → v18: when the task was made (absent = before v18, unknown).
    createdAt: t.createdAt ? String(t.createdAt) : null,
    priority: t.priority != null ? Number(t.priority) : null,
    timepressure: t.timepressure || null,
    trackedMs: Math.max(0, Number(t.trackedMs) || 0),
    timerStartedAt: t.timerStartedAt != null ? Number(t.timerStartedAt) : null,
    who: t.who != null ? String(t.who) : '',
    note: t.note != null ? String(t.note) : '',
    blockingNote: t.blockingNote != null ? String(t.blockingNote) : '',
    parentId: t.parentId ? String(t.parentId) : null,
    // LNO: migrate legacy lt boolean
    lno: t.lno === 'L' || t.lno === 'N' || t.lno === 'O' ? t.lno
      : t.lt === true ? 'L' : t.lt === false ? 'N' : (t.lno ?? null),
    triaged: !!t.triaged,
    // Who does it: me, a person (delegateTo), or the assistant. v10 → v11; absent = me.
    assignee: t.assignee === 'person' || t.assignee === 'ai' ? t.assignee : 'me',
    delegateTo: t.delegateTo != null ? String(t.delegateTo) : '',
    // How a delegated task is handed over (optional, absent = not said).
    delegateVia: ['call', 'message', 'email'].includes(t.delegateVia) ? t.delegateVia : null,
    // Assistant work (v11 → v12): which worker runs it, whether it sees the plan, re-run requests.
    ...normalizeAgentFields(t),
  };
}
export function newTask(name, extra) {
  return normalizeTask({
    id: uid(), name, who: '', note: '', blockingNote: '', parentId: null, blocking: null, lt: null, size: null,
    subtasks: [], draining: false, done: false, trackedMs: 0, timerStartedAt: null,
    createdAt: new Date().toISOString(),
    ...(extra || {}),
  });
}
export function isTopLevelTask(t) {
  return t && !t.parentId;
}
export function childTasksOf(parentId) {
  return state.tasks.filter(t => t.parentId === parentId && t.status !== 'someday');
}
export function taskElapsedMs(t) {
  const base = Math.max(0, Number(t.trackedMs) || 0);
  if (t.timerStartedAt) return base + Math.max(0, Date.now() - t.timerStartedAt);
  return base;
}
export function formatTracked(ms) {
  const totalSec = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s);
  return m + ':' + pad2(s);
}
export function anyTimerRunning() {
  return state.tasks.some(t => !!t.timerStartedAt);
}
export function ensureTimerTick() {
  if (anyTimerRunning()) {
    if (!state.timerTickId) state.timerTickId = setInterval(refreshRunningTimers, 1000);
  } else if (state.timerTickId) { clearInterval(state.timerTickId);
    state.timerTickId = null; }
}
export function refreshRunningTimers() {
  document.querySelectorAll('[data-timer-display]').forEach(el => {
    const t = state.tasks.find(x => x.id === el.dataset.timerDisplay);
    if (!t) return;
    el.textContent = formatTracked(taskElapsedMs(t));
    el.classList.toggle('running', !!t.timerStartedAt);
  });
  ensureTimerTick();
}
export function setHideDone(v) {
  state.hideDone = !!v;
  const toggle = document.getElementById('hide-done-toggle');
  if (toggle) toggle.checked = state.hideDone;
  deps.renderDashboard();
}
/**
 * Switch done on or off and record when. The merge resolves done by `doneChangedAt`, not by the
 * record's `updatedAt`, so a stale device rolling the task forward cannot undo a check-off.
 */
export function setTaskDone(t, checked, now = new Date().toISOString()) {
  const done = !!checked;
  if (!!t.done === done) return false;
  t.done = done;
  if (done) t.status = 'done';
  else if (t.status === 'done') t.status = 'todo';
  t.doneAt = done ? now : null;
  t.doneChangedAt = now;
  return true;
}
export function toggleTaskDone(id, checked) {
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  const becameDone = !!checked && !t.done;
  setTaskDone(t, checked);
  if (t.done && t.timerStartedAt) { t.trackedMs = taskElapsedMs(t);
    t.timerStartedAt = null; }
  if (becameDone && typeof window.onTaskDoneMaybeLearn === 'function') {
    window.onTaskDoneMaybeLearn(t, true);
  }
  if (becameDone && typeof window.deriveActivityRules === 'function') {
    window.deriveActivityRules();
  }
  deps.save();
  ensureTimerTick();
  deps.renderDashboard();
  if (document.getElementById('phase-year')?.classList.contains('active')) {
    deps.renderYear();
  }
  if (becameDone && typeof window.onTaskDoneMaybeOutcome === 'function') window.onTaskDoneMaybeOutcome(t);
}
export function startTaskTimer(id) {
  const t = state.tasks.find(x => x.id === id);
  if (!t || t.done) return;
  if (!t.timerStartedAt) t.timerStartedAt = Date.now();
  deps.save();
  ensureTimerTick();
  deps.renderDashboard();
}
export function pauseTaskTimer(id) {
  const t = state.tasks.find(x => x.id === id);
  if (!t || !t.timerStartedAt) return;
  t.trackedMs = taskElapsedMs(t);
  t.timerStartedAt = null;
  deps.save();
  ensureTimerTick();
  deps.renderDashboard();
}
export function stopTaskTimer(id) {
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  if (t.timerStartedAt) t.trackedMs = taskElapsedMs(t);
  t.timerStartedAt = null;
  deps.save();
  ensureTimerTick();
  deps.renderDashboard();
}
/** Tracked time and one timer button: ▶ starts, ■ stops (the time is kept, so stop = pause). */
export function chipControlsHTML(t) {
  const running = !!t.timerStartedAt;
  const ms = taskElapsedMs(t);
  return `<div class="chip-actions"${stop('pointerdown', 'click')}>
    <span class="chip-timer-time ${ running ? 'running' : '' } ${ ms ? '' : 'zero' }" data-timer-display="${ t.id }">${ formatTracked(ms) }</span>
    ${ running
      ? `<button type="button" class="chip-timer-btn card-btn active" ${act('stopTaskTimer', t.id)} title="Stop the timer (time is kept)" aria-label="Stop timer">■</button>`
      : `<button type="button" class="chip-timer-btn card-btn" ${act('startTaskTimer', t.id)} ${ t.done ? 'disabled' : '' } title="Start the timer" aria-label="Start timer">▶</button>` }
  </div>`;
}
