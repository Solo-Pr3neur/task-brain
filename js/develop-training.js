/** Develop: training budget, Learn blocks, checks and the Sunday reflection. */
import {
  today, ensureDevelop, TRACKS, hyp, normalizeDevelopSettings, resp, normalizeCheck, setResponseStatus,
  CHECK_AFTER_DAYS, normalizeReflection, str, nowIso, sundayOf, isoWeek, addHypothesis,
} from './develop-model.js';
import { parseYmd, addDaysLocal, formatYmd, state, newTask } from './state.js';
import { computeSignals, areaTotal } from './develop-signals.js';
import { isTaskDay } from './blocks.js';

// ---------- training budget and Learn blocks ----------

/** Monday..Sunday of the week of ymd. */
export function weekDays(ymd = today()) {
  const d = parseYmd(ymd);
  const mon = addDaysLocal(d, -((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => formatYmd(addDaysLocal(mon, i)));
}

/** Minutes per track the owner set aside (weekly budget × split). */
export function trackBudget(track) {
  ensureDevelop();
  const s = state.developSettings;
  return Math.round(s.weeklyMinutes * (s.split[track] || 0) / 100);
}

/** Per track: budget, minutes planned by open training responses, minutes of Learn blocks done this week. */
export function budgetUse(ymd = today()) {
  ensureDevelop();
  const days = new Set(weekDays(ymd));
  const open = state.developResponses.filter(r => r.type === 'train' && r.status === 'open');
  const trackOf = new Map(state.developResponses.filter(r => r.type === 'train').map(r => [r.id, r.track]));
  return Object.keys(TRACKS).map(track => ({
    track,
    budget: trackBudget(track),
    planned: open.filter(r => r.track === track).reduce((n, r) => n + r.weeklyMinutes, 0),
    done: state.tasks.filter(t => t.done && t.developResponseId && trackOf.get(t.developResponseId) === track && days.has(t.date))
      .reduce((n, t) => n + (Number(t.duration) || 0), 0),
  }));
}

/** What is left of a track's budget, as a starting value for a new training (30 to 120 min). */
export function suggestedMinutes(track) {
  const u = budgetUse().find(x => x.track === track);
  const left = u ? u.budget - u.planned : 0;
  return Math.max(30, Math.min(120, Math.round(left / 15) * 15 || 30));
}

/**
 * Each open training gets its sessions as Learn tasks in the week of ymd, on the days still ahead
 * (work days first, one per day). They have no start time: the owner places them. Idempotent.
 */
export function ensureTrainBlocks(ymd = today()) {
  ensureDevelop();
  const days = weekDays(ymd);
  const ahead = days.filter(d => d >= ymd);
  let added = 0;
  state.developResponses.filter(r => r.type === 'train' && r.status === 'open').forEach(r => {
    const h = hyp(r.hypothesisId);
    const mine = state.tasks.filter(t => t.developResponseId === r.id && days.includes(t.date));
    const taken = new Set(mine.map(t => t.date));
    const free = ahead.filter(d => !taken.has(d));
    const work = free.filter(isTaskDay);
    const pool = work.length >= r.sessions - mine.length ? work : free;
    const missing = Math.min(Math.max(0, r.sessions - mine.length), pool.length);
    const step = pool.length / Math.max(1, missing);
    for (let i = 0; i < missing; i++) {
      const date = pool[Math.floor(i * step)];
      const t = newTask(`Learn: ${r.text || (h && h.text) || 'training'}`.slice(0, 140), {
        projectId: (h && h.area.projectId) || 'personal', project: (h && h.area.projectId) || 'personal',
        domain: (h && h.area.domain) || 'Personal', activity: 'learn', lane: 'learn', status: 'todo', lno: 'L',
        date, duration: Math.max(15, Math.round(r.weeklyMinutes / r.sessions / 5) * 5),
        developResponseId: r.id, note: `Training (${TRACKS[r.track]}) from Develop: ${h ? h.text : ''}`,
      });
      state.tasks.push(t);
      r.taskIds.push(t.id);
      added++;
    }
  });
  return added;
}

export function setBudget({ weeklyMinutes, split } = {}) {
  ensureDevelop();
  state.developSettings = normalizeDevelopSettings({ ...state.developSettings, ...(weeklyMinutes != null ? { weeklyMinutes } : {}), ...(split ? { split } : {}) });
  return state.developSettings;
}

/** Open responses whose check date has come. */
export function checksDue(ymd = today()) {
  return (state.developResponses || []).filter(r => r.status === 'open' && r.success.checkAfter <= ymd);
}

/** The owner's verdict at a check. Develop shows the numbers; it never decides "better" itself. */
export function recordCheck(rid, { verdict = 'unsure', note = '', next = 'keep', signals = null } = {}) {
  ensureDevelop();
  const r = resp(rid);
  if (!r) return null;
  const sig = signals || computeSignals(state.tasks);
  const c = normalizeCheck({
    responseId: r.id, at: today(), baseline: r.success.baseline ?? null,
    current: r.success.areaKey ? areaTotal(sig, r.success.areaKey) : null, ownerVerdict: verdict, note,
  });
  state.developChecks.push(c);
  if (next === 'close') setResponseStatus(r.id, 'closed');
  else if (next === 'drop') setResponseStatus(r.id, 'dropped');
  else r.success.checkAfter = formatYmd(addDaysLocal(new Date(), CHECK_AFTER_DAYS));
  return c;
}

export function saveReflection(week, fields) {
  ensureDevelop();
  let r = state.developReflections.find(x => x.week === week);
  if (!r) { r = normalizeReflection({ week }); state.developReflections.push(r); }
  ['hard', 'draining', 'outOfDepth'].forEach(k => { if (fields && k in fields) r[k] = str(fields[k]).trim(); });
  // The Sunday task for this week is done once its reflection is written.
  const sunday = sundayOfWeek(week);
  state.tasks.filter(t => t.developReflection && t.date === sunday && !t.done).forEach(t => {
    t.done = true; t.status = 'done'; t.doneAt = nowIso(); t.doneChangedAt = t.doneAt;
  });
  return r;
}
export function sundayOfWeek(week) {
  const [y, w] = week.split('-W').map(Number);
  const jan4 = new Date(y, 0, 4);
  const mon = addDaysLocal(jan4, -((jan4.getDay() + 6) % 7) + (w - 1) * 7);
  return formatYmd(addDaysLocal(mon, 6));
}

export const REFLECTION_START = '18:00';
/** With the Sunday reflection on: one 10-minute task on the coming Sunday, unless this week has one. */
export function ensureReflectionTask(ymd = today()) {
  ensureDevelop();
  if (!state.developSettings.sundayReflection) return null;
  const sunday = sundayOf(ymd);
  const week = isoWeek(sunday);
  const written = state.developReflections.some(r => r.week === week && (r.hard || r.draining || r.outOfDepth));
  const existing = state.tasks.find(t => t.developReflection && t.date === sunday);
  if (existing || written) return existing || null;
  const t = newTask('Weekly reflection (Develop)', {
    projectId: 'personal', project: 'personal', domain: 'Personal', activity: 'research', lane: 'research',
    date: sunday, start: REFLECTION_START, duration: 10, status: 'todo', developReflection: true,
    note: 'What was hard? What drained you? Where did you feel out of your depth? Opens in Develop.',
  });
  state.tasks.push(t);
  return t;
}

/** Turn a legacy skill into an open hypothesis. Lens left empty: being on the old list is not a diagnosis. */
export function skillToHypothesis(skillId) {
  const s = (state.skills || []).find(x => x.id === skillId);
  if (!s) return null;
  return addHypothesis({ text: `I may need to get better at ${s.name}`, source: 'legacy-skill' });
}
