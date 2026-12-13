/**
 * Friction signals for Develop: counts read from fields tasks already carry. Pure, no DOM, no state,
 * so it runs in Node tests. Signals describe what happened ("2 partial, 1 slipped"); they never name a
 * cause. The owner reads them through the COM-B lens and decides (js/develop.js).
 *
 *   slip      a missed day (`missed`, set when an open task rolls forward)
 *   redefer   a task deferred 2+ times (`deferred`); one deferral is normal prioritising and is not counted
 *   failed    outcome "Didn't work"         partial   outcome "Partly"
 *   draining  marked draining (undated flag: dated by doneAt, else its day)
 *   overrun   took longer than planned: the owner said "Longer" on the outcome sheet, or the timer shows
 *             > 1.25 × the planned length. A task counts as measured when it has either. Only shown for a
 *             group with at least MIN_TIMED measured tasks; below that the coverage note says why.
 */

export const SIGNAL_KINDS = ['slip', 'redefer', 'failed', 'partial', 'overrun', 'draining'];
export const SIGNAL_LABELS = {
  slip: 'slipped', redefer: 'deferred again', failed: "didn't work", partial: 'partly done',
  overrun: 'took longer', draining: 'draining',
};
export const OVERRUN_FACTOR = 1.25;
export const MIN_TRACKED_MS = 5 * 60 * 1000;
export const MIN_TIMED = 5;

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function ymdOf(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function minusDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return ymdOf(new Date(y, m - 1, d - n));
}
/** The day a finished task counts on: when it was done, else its scheduled day. */
function finishedDay(t) {
  if (t.doneAt) {
    const d = new Date(t.doneAt);
    if (!Number.isNaN(d.getTime())) return ymdOf(d);
  }
  return YMD.test(String(t.date || '')) ? t.date : null;
}

/** Group key: project if it has one, else domain; then activity. */
export function areaOf(t) {
  return {
    projectId: t.projectId || t.project || null,
    domain: t.domain || null,
    activity: t.activity || t.lane || 'act',
  };
}
export function areaKey(a) {
  return `${a.projectId || (a.domain ? 'domain:' + a.domain : 'none')}|${a.activity || 'act'}`;
}

/**
 * @param {object[]} tasks
 * @param {{ today?: string, weeks?: number }} [opts]
 * @returns {{ from: string, to: string, groups: object[], totals: object }}
 */
export function computeSignals(tasks, { today = ymdOf(new Date()), weeks = 4 } = {}) {
  const from = minusDays(today, weeks * 7 - 1);
  const inWindow = d => !!d && d >= from && d <= today;
  const groups = new Map();
  const group = t => {
    const area = areaOf(t);
    const key = areaKey(area);
    if (!groups.has(key)) {
      groups.set(key, {
        key, ...area, counts: Object.fromEntries(SIGNAL_KINDS.map(k => [k, 0])),
        taskIds: Object.fromEntries(SIGNAL_KINDS.map(k => [k, []])), done: 0, timed: 0, overrunShown: false,
      });
    }
    return groups.get(key);
  };
  const add = (g, kind, t, n = 1) => {
    g.counts[kind] += n;
    if (!g.taskIds[kind].includes(t.id)) g.taskIds[kind].push(t.id);
  };

  (tasks || []).forEach(t => {
    if (!t || (t.status === 'someday' && !(t.missed || []).length && !(t.deferred || []).length)) return;
    const g = group(t);
    const slips = (Array.isArray(t.missed) ? t.missed : []).filter(inWindow).length;
    if (slips) add(g, 'slip', t, slips);
    const deferred = Array.isArray(t.deferred) ? t.deferred : [];
    if (deferred.length >= 2 && deferred.some(inWindow)) add(g, 'redefer', t);
    if (!t.done) {
      if (t.draining && inWindow(t.date)) add(g, 'draining', t);
      return;
    }
    const day = finishedDay(t);
    if (!inWindow(day)) return;
    g.done += 1;
    const result = t.outcome && t.outcome.result;
    if (result === 'failed') add(g, 'failed', t);
    if (result === 'partial') add(g, 'partial', t);
    if (t.draining) add(g, 'draining', t);
    const tracked = Number(t.trackedMs) || 0;
    const said = t.outcome && t.outcome.length;
    const timed = tracked >= MIN_TRACKED_MS;
    if (timed || said) {
      g.timed += 1;
      const planned = (Number(t.duration) || 0) * 60000;
      // The owner's own answer wins over the timer: a timer left running says less than "Longer".
      const longer = said ? said === 'longer' : planned > 0 && tracked > OVERRUN_FACTOR * planned;
      if (longer) add(g, 'overrun', t);
    }
  });

  const list = [...groups.values()].map(g => {
    g.overrunShown = g.timed >= MIN_TIMED;
    if (!g.overrunShown) { g.counts.overrun = 0; g.taskIds.overrun = []; }
    g.total = SIGNAL_KINDS.reduce((n, k) => n + g.counts[k], 0);
    return g;
  }).filter(g => g.total > 0 || g.done > 0)
    .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));

  const totals = list.reduce((acc, g) => {
    acc.done += g.done; acc.timed += g.timed; acc.signals += g.total;
    return acc;
  }, { done: 0, timed: 0, signals: 0 });
  return { from, to: today, groups: list, totals };
}

/** "2 partly done · 1 slipped": the counts of one group, largest first, zero counts left out. */
export function signalSummary(g) {
  return SIGNAL_KINDS.filter(k => g.counts[k])
    .sort((a, b) => g.counts[b] - g.counts[a])
    .map(k => `${g.counts[k]} ${SIGNAL_LABELS[k]}`).join(' · ');
}

/** Coverage note for timing: says plainly when there is too little to judge overruns. */
export function coverageNote(g) {
  if (g.overrunShown) return `${g.timed} of ${g.done} finished tasks were timed or rated for length.`;
  if (!g.done) return 'Nothing finished here in this period.';
  return `${g.timed} of ${g.done} finished tasks were timed or rated for length: too few to say whether things take longer than planned.`;
}

/** Signal total for one area, for a later check against the baseline taken when a response opened. */
export function areaTotal(signals, key) {
  const g = signals.groups.find(x => x.key === key);
  return g ? g.total : 0;
}
