/**
 * Develop: a diagnostic, not a training planner. It shows friction (js/develop-signals.js and a weekly
 * reflection), lets the owner write hypotheses about it with the evidence attached, and asks what is
 * behind each one through the COM-B lens (Michie et al. 2011): Capability, Opportunity, Motivation.
 * The lens is for thinking it through, not an algorithm: Develop never picks the lens or the response.
 *
 * A confirmed hypothesis gets a response. Training (Dojo) is one of eight and never the default: a hard
 * situation is not a skill gap unless the owner says so. Every response gets a check date; at the check
 * the owner says whether the friction dropped.
 *
 * Persisted (data v17): developReflections, developHypotheses, developResponses, developChecks
 * (merged record by record) and developSettings (one unit).
 */
import { state, esc, newTask, formatYmd, parseYmd, addDaysLocal, allProjects } from './state.js';
import { deps } from './deps.js';
import { act, actOn } from './actions.js';
import { computeSignals, signalSummary, coverageNote, areaKey, areaTotal, SIGNAL_LABELS } from './develop-signals.js';
import { isTaskDay } from './blocks.js';

export const LENSES = {
  capability: { label: 'Capability', hint: 'Knowing how: knowledge, skill, practice.', example: 'I froze on a graph problem I could not solve.' },
  opportunity: { label: 'Opportunity', hint: 'What is around you: time, setup, people, authority, resources.', example: 'Prep keeps getting pushed out by client work.' },
  motivation: { label: 'Motivation', hint: 'Wanting to: energy, habits, doubts, what it means to you.', example: 'I dread writing cover letters and put them off.' },
};

/**
 * Response types. `fits` only orders the list once a lens is picked; every type is always offered.
 * Without a lens training is near the end, so it is never the default answer.
 */
export const RESPONSE_TYPES = {
  environment: { label: 'Change the setup or schedule', fits: ['opportunity'], activity: 'act', prefix: '' },
  clarify: { label: 'Clarify expectations or authority', fits: ['opportunity'], activity: 'communicate', prefix: 'Clarify: ' },
  reduce: { label: 'Take on less', fits: ['opportunity', 'motivation'], activity: 'act', prefix: 'Drop or renegotiate: ' },
  delegate: { label: 'Hand it to someone', fits: ['opportunity'], activity: 'communicate', prefix: 'Hand over: ' },
  recover: { label: 'Add recovery', fits: ['opportunity', 'motivation'], activity: null, prefix: '' },
  ask: { label: 'Ask for help', fits: ['capability', 'opportunity'], activity: 'communicate', prefix: 'Ask: ' },
  train: { label: 'Train it (Dojo)', fits: ['capability'], activity: 'learn', prefix: '' },
  monitor: { label: 'Accept it and keep an eye on it', fits: [], activity: null, prefix: '' },
};
const TYPE_ORDER = Object.keys(RESPONSE_TYPES);
/** Training orders open at once (Dojo). */
export const MAX_TRAIN = 3;
/** Training responses: Learn blocks in Shijin plus an order in dojo/orders.json (js/dojo.js). */
export const TRAIN_ENABLED = true;
export const TRACKS = { knowledge: 'Knowledge', dev: 'Dev', business: 'Business' };
export const DEFAULT_SESSIONS = 2;
export const CHECK_AFTER_DAYS = 28;

export const DEFAULT_SETTINGS = {
  weeklyMinutes: 480,
  split: { knowledge: 50, dev: 30, business: 20 },
  sundayReflection: false,
};

const id = p => p + '-' + Math.random().toString(36).slice(2, 10);
const today = () => formatYmd(new Date());
const nowIso = () => new Date().toISOString();
const str = v => (v == null ? '' : String(v));

// ---------- normalize (data v16 → v17: all absent = empty) ----------

const STATUSES = ['open', 'confirmed', 'rejected', 'retired'];
const LENS_IDS = Object.keys(LENSES);

export function normalizeHypothesis(h) {
  if (!h || typeof h !== 'object' || !str(h.text).trim()) return null;
  const area = h.area && typeof h.area === 'object' ? h.area : {};
  return {
    id: str(h.id) || id('hy'),
    text: str(h.text).trim(),
    ...(h.originalText ? { originalText: str(h.originalText) } : {}),
    area: { projectId: area.projectId || null, domain: area.domain || null, activity: area.activity || null },
    source: ['owner', 'reflection', 'signal', 'legacy-skill'].includes(h.source) ? h.source : 'owner',
    lens: Array.isArray(h.lens) ? [...new Set(h.lens.filter(l => LENS_IDS.includes(l)))] : [],
    lensNote: str(h.lensNote),
    status: STATUSES.includes(h.status) ? h.status : 'open',
    rejectReason: str(h.rejectReason),
    evidence: Array.isArray(h.evidence) ? h.evidence.filter(e => e && typeof e === 'object').map(e => ({
      kind: str(e.kind), summary: str(e.summary),
      ...(Array.isArray(e.taskIds) ? { taskIds: e.taskIds.map(String) } : {}),
      ...(e.reflectionId ? { reflectionId: str(e.reflectionId) } : {}),
      ...(e.window ? { window: str(e.window) } : {}),
    })) : [],
    createdAt: str(h.createdAt) || nowIso(),
    ...(h.decidedAt ? { decidedAt: str(h.decidedAt) } : {}),
    ...(h.editedAt ? { editedAt: str(h.editedAt) } : {}),
    ...(h.updatedAt ? { updatedAt: h.updatedAt } : {}),
  };
}

export function normalizeResponse(r) {
  if (!r || typeof r !== 'object' || !RESPONSE_TYPES[r.type]) return null;
  const success = r.success && typeof r.success === 'object' ? r.success : {};
  return {
    id: str(r.id) || id('rs'),
    hypothesisId: str(r.hypothesisId),
    type: r.type,
    text: str(r.text),
    ...(r.type === 'train' ? {
      track: Object.keys(TRACKS).includes(r.track) ? r.track : 'knowledge',
      weeklyMinutes: Math.max(0, Math.round(Number(r.weeklyMinutes) || 0)),
      sessions: Math.min(7, Math.max(1, Math.round(Number(r.sessions) || DEFAULT_SESSIONS))),
    } : {}),
    ...(r.who ? { who: str(r.who) } : {}),
    taskIds: Array.isArray(r.taskIds) ? r.taskIds.map(String) : [],
    success: {
      text: str(success.text),
      ...(success.areaKey ? { areaKey: str(success.areaKey) } : {}),
      ...(success.baseline != null ? { baseline: Number(success.baseline) || 0 } : {}),
      checkAfter: /^\d{4}-\d{2}-\d{2}$/.test(str(success.checkAfter)) ? success.checkAfter : formatYmd(addDaysLocal(new Date(), CHECK_AFTER_DAYS)),
    },
    status: ['open', 'closed', 'dropped'].includes(r.status) ? r.status : 'open',
    openedAt: str(r.openedAt) || nowIso(),
    ...(r.closedAt ? { closedAt: str(r.closedAt) } : {}),
    ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}),
  };
}

export function normalizeReflection(r) {
  if (!r || typeof r !== 'object' || !str(r.week)) return null;
  return {
    id: str(r.id) || id('rf'),
    week: str(r.week),
    hard: str(r.hard), draining: str(r.draining), outOfDepth: str(r.outOfDepth),
    ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}),
  };
}

export function normalizeCheck(c) {
  if (!c || typeof c !== 'object' || !c.responseId) return null;
  return {
    id: str(c.id) || id('ck'),
    responseId: str(c.responseId),
    at: str(c.at) || today(),
    baseline: c.baseline != null ? Number(c.baseline) || 0 : null,
    current: c.current != null ? Number(c.current) || 0 : null,
    ownerVerdict: ['better', 'same', 'worse', 'unsure'].includes(c.ownerVerdict) ? c.ownerVerdict : 'unsure',
    note: str(c.note),
    ...(c.updatedAt ? { updatedAt: c.updatedAt } : {}),
  };
}

export function normalizeDevelopSettings(s) {
  const src = s && typeof s === 'object' ? s : {};
  const split = src.split && typeof src.split === 'object' ? src.split : {};
  const pct = (v, d) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Math.round(Number(v)))) : d);
  return {
    weeklyMinutes: Number.isFinite(Number(src.weeklyMinutes)) ? Math.max(0, Math.round(Number(src.weeklyMinutes))) : DEFAULT_SETTINGS.weeklyMinutes,
    split: {
      knowledge: pct(split.knowledge, DEFAULT_SETTINGS.split.knowledge),
      dev: pct(split.dev, DEFAULT_SETTINGS.split.dev),
      business: pct(split.business, DEFAULT_SETTINGS.split.business),
    },
    sundayReflection: !!src.sundayReflection,
  };
}

/** Read the v17 fields from a payload into state (absent in older files = empty). */
export function applyDevelopPayload(d) {
  const list = (v, fn) => (Array.isArray(v) ? v.map(fn).filter(Boolean) : []);
  state.developReflections = list(d && d.developReflections, normalizeReflection);
  state.developHypotheses = list(d && d.developHypotheses, normalizeHypothesis);
  state.developResponses = list(d && d.developResponses, normalizeResponse);
  state.developChecks = list(d && d.developChecks, normalizeCheck);
  state.developSettings = normalizeDevelopSettings(d && d.developSettings);
}

export function ensureDevelop() {
  ['developReflections', 'developHypotheses', 'developResponses', 'developChecks'].forEach(k => {
    if (!Array.isArray(state[k])) state[k] = [];
  });
  if (!state.developSettings) state.developSettings = normalizeDevelopSettings(null);
}

// ---------- weeks ----------

/** ISO week, e.g. "2026-W50". */
export function isoWeek(ymd) {
  const d = parseYmd(ymd);
  const day = (d.getDay() + 6) % 7;
  const thu = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + 3);
  const jan4 = new Date(thu.getFullYear(), 0, 4);
  const week = 1 + Math.round(((thu - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return `${thu.getFullYear()}-W${String(week).padStart(2, '0')}`;
}
/** The Sunday that closes the week of ymd (ymd itself when it is a Sunday). */
export function sundayOf(ymd) {
  const d = parseYmd(ymd);
  return formatYmd(addDaysLocal(d, (7 - d.getDay()) % 7));
}

// ---------- model ----------

const hyp = hid => (state.developHypotheses || []).find(h => h.id === hid);
const resp = rid => (state.developResponses || []).find(r => r.id === rid);

/** Response types in the order to show them for this lens. All of them, always. */
export function responseTypesFor(lens = []) {
  const picked = Array.isArray(lens) ? lens : [];
  const score = t => (t === 'monitor' ? -1 : RESPONSE_TYPES[t].fits.filter(f => picked.includes(f)).length);
  return [...TYPE_ORDER].sort((a, b) => {
    if (a === 'monitor' || b === 'monitor') return a === 'monitor' ? 1 : -1;
    return score(b) - score(a) || TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b);
  });
}

export function addHypothesis({ text, area = {}, source = 'owner', evidence = [] }) {
  ensureDevelop();
  const h = normalizeHypothesis({ text, area, source, evidence, status: 'open', createdAt: nowIso() });
  if (!h) return null;
  state.developHypotheses.push(h);
  return h;
}

/** Evidence snapshot of a signal group, so a later check has something to compare with. */
export function evidenceFromGroup(g, signals) {
  return Object.keys(g.counts).filter(k => g.counts[k]).map(k => ({
    kind: k, summary: `${g.counts[k]} ${SIGNAL_LABELS[k]}`, taskIds: [...g.taskIds[k]],
    window: `${signals.from}..${signals.to}`,
  }));
}

export function editHypothesis(hid, text) {
  const h = hyp(hid);
  const t = str(text).trim();
  if (!h || !t || t === h.text) return h;
  if (!h.originalText) h.originalText = h.text;
  h.text = t;
  h.editedAt = nowIso();
  return h;
}

export function setHypothesisStatus(hid, status, reason = '') {
  const h = hyp(hid);
  if (!h || !STATUSES.includes(status)) return h;
  h.status = status;
  h.decidedAt = nowIso();
  if (status === 'rejected') h.rejectReason = str(reason).trim();
  return h;
}

export function setLens(hid, lens, note) {
  const h = hyp(hid);
  if (!h) return h;
  h.lens = [...new Set((lens || []).filter(l => LENS_IDS.includes(l)))];
  if (note != null) h.lensNote = str(note).trim();
  return h;
}

export function openTrainCount() {
  return (state.developResponses || []).filter(r => r.type === 'train' && r.status === 'open').length;
}

function evidenceTaskIds(h) {
  const ids = new Set();
  (h.evidence || []).forEach(e => (e.taskIds || []).forEach(x => ids.add(x)));
  return [...ids];
}

/**
 * Open a response to a hypothesis and make it concrete in Shijin:
 *   environment / clarify / reduce / ask → a task to do (unscheduled, so it lands in Organize)
 *   delegate → a hand-over task; with `who`, open evidence tasks get that person as delegate
 *   recover  → open evidence tasks get their break planned (js/recovery.js)
 *   monitor  → nothing but the check date
 *   train    → Learn blocks each week (ensureTrainBlocks) and an order in dojo/orders.json (js/dojo.js)
 */
export function addResponse(hid, { type, text = '', who = '', successText = '', checkAfter = null, signals = null, track = 'knowledge', weeklyMinutes = null, sessions = DEFAULT_SESSIONS } = {}) {
  ensureDevelop();
  const h = hyp(hid);
  const def = RESPONSE_TYPES[type];
  if (!h || !def) return null;
  if (type === 'train' && (!TRAIN_ENABLED || openTrainCount() >= MAX_TRAIN)) return null;
  const key = areaKey(h.area);
  const sig = signals || computeSignals(state.tasks);
  const r = normalizeResponse({
    hypothesisId: h.id, type, text: str(text).trim(), who: str(who).trim(),
    ...(type === 'train' ? { track, weeklyMinutes: weeklyMinutes ?? suggestedMinutes(track), sessions } : {}),
    success: { text: str(successText).trim(), areaKey: key, baseline: areaTotal(sig, key), checkAfter: checkAfter || formatYmd(addDaysLocal(new Date(), CHECK_AFTER_DAYS)) },
    status: 'open', openedAt: nowIso(),
  });
  const linked = evidenceTaskIds(h).map(x => state.tasks.find(t => t.id === x)).filter(t => t && !t.done);
  if (def.activity && type !== 'train') {
    const name = (def.prefix + (r.text || h.text)).slice(0, 140);
    const t = newTask(name, {
      projectId: h.area.projectId || null, project: h.area.projectId || null, domain: h.area.domain || null,
      activity: def.activity, lane: def.activity, status: 'todo', developResponseId: r.id,
      note: `From Develop: ${h.text}`,
    });
    state.tasks.push(t);
    r.taskIds.push(t.id);
  }
  if (type === 'delegate' && r.who) {
    linked.forEach(t => { t.assignee = 'person'; t.delegateTo = r.who; if (!r.taskIds.includes(t.id)) r.taskIds.push(t.id); });
  }
  if (type === 'recover') {
    linked.forEach(t => { t.recovery = 'planned'; if (!r.taskIds.includes(t.id)) r.taskIds.push(t.id); });
  }
  state.developResponses.push(r);
  if (h.status === 'open') setHypothesisStatus(h.id, 'confirmed');
  if (type === 'train') ensureTrainBlocks();
  return r;
}

export function setResponseStatus(rid, status) {
  const r = resp(rid);
  if (!r || !['open', 'closed', 'dropped'].includes(status)) return r;
  r.status = status;
  if (status === 'open') delete r.closedAt;
  else {
    r.closedAt = nowIso();
    // A training that ends takes its unfinished future Learn blocks with it; done ones stay as history.
    if (r.type === 'train') {
      const t0 = today();
      const gone = new Set(state.tasks.filter(t => t.developResponseId === r.id && !t.done && t.date && t.date >= t0).map(t => t.id));
      state.tasks = state.tasks.filter(t => !gone.has(t.id));
      r.taskIds = r.taskIds.filter(x => !gone.has(x));
    }
  }
  return r;
}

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
function sundayOfWeek(week) {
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

// ---------- UI ----------

const projectName = pid => {
  if (!pid) return '';
  const p = (state.projects || []).find(x => x.id === pid) || allProjects().find(x => x.id === pid);
  return (p && (p.name || p.label)) || pid;
};
const ACTIVITY_LABEL = { research: 'Research / Plan', communicate: 'Communicate', act: 'Act', learn: 'Learn' };
export function areaLabel(a) {
  const where = a.projectId ? projectName(a.projectId) : a.domain || 'No project';
  return a.activity ? `${where} · ${ACTIVITY_LABEL[a.activity] || a.activity}` : where;
}
const shortDate = ymd => { const d = parseYmd(ymd); return d ? `${d.getDate()}.${d.getMonth() + 1}.` : ''; };

let sheet = null;

export function renderDevelop() {
  ensureDevelop();
  const main = document.getElementById('skills-panel');
  const side = document.getElementById('develop-side');
  if (!main || !side) return;
  const signals = computeSignals(state.tasks);
  main.innerHTML = checksHTML() + reflectionHTML() + hypothesesHTML() + responsesHTML();
  // Dojo's progress is read lazily (throttled); render again only when it changed.
  const before = state.dojoProgress && state.dojoProgress.updatedAt;
  Promise.resolve(deps.refreshDojoProgress()).then(p => {
    if ((p && p.updatedAt) !== before && document.getElementById('skills-panel')) renderDevelop();
  }).catch(() => {});
  side.innerHTML = budgetHTML() + signalsHTML(signals) + leverageHTML() + legacyHTML();
}

function checksHTML() {
  const due = checksDue();
  if (!due.length) return '';
  return `<section class="develop-card develop-checks">
    <h3>Time to check</h3>
    <p class="develop-note">Did the friction drop? Only you can say; the numbers are a hint.</p>
    <ul class="develop-list">${due.map(r => {
      const h = hyp(r.hypothesisId);
      return `<li><span><strong>${esc(RESPONSE_TYPES[r.type].label)}</strong> · ${esc(r.text || (h && h.text) || '')}</span>
        <button type="button" class="btn" ${act('developOpenCheck', r.id)}>Check</button></li>`;
    }).join('')}</ul></section>`;
}

function reflectionHTML() {
  const week = isoWeek(today());
  const r = state.developReflections.find(x => x.week === week);
  const filled = r && (r.hard || r.draining || r.outOfDepth);
  const on = state.developSettings.sundayReflection;
  const line = (label, v) => (v ? `<p class="develop-reflect-line"><span>${label}</span> ${esc(v)}</p>` : '');
  return `<section class="develop-card develop-reflection">
    <div class="develop-card-head"><h3>This week</h3>
      <button type="button" class="btn ${filled ? '' : 'primary'}" ${act('developOpenReflection', week)}>${filled ? 'Edit' : 'Reflect'}</button></div>
    ${filled ? line('Hard:', r.hard) + line('Drained me:', r.draining) + line('Out of my depth:', r.outOfDepth)
      + `<button type="button" class="btn develop-link" ${act('developHypothesisFromReflection', r.id)}>+ Hypothesis from this</button>`
      : '<p class="develop-note">What was hard, what drained you, where you felt out of your depth. Task data never shows these.</p>'}
    <label class="develop-toggle"><input type="checkbox" ${on ? 'checked' : ''} ${actOn('change', 'developSetSunday', '$checked')} />
      Put a 10-minute reflection on my calendar every Sunday</label>
  </section>`;
}

function evidenceHTML(h) {
  if (!h.evidence.length) return '';
  const names = ids => (ids || []).map(x => state.tasks.find(t => t.id === x)).filter(Boolean).map(t => esc(t.name)).join(', ');
  return `<details class="develop-evidence"><summary>Evidence (${h.evidence.length})</summary><ul>${h.evidence.map(e => {
    const refl = e.reflectionId && state.developReflections.find(x => x.id === e.reflectionId);
    return `<li>${esc(e.summary)}${e.taskIds && e.taskIds.length ? `: <span class="develop-tasks">${names(e.taskIds)}</span>` : ''}${refl ? ` (week ${esc(refl.week)})` : ''}</li>`;
  }).join('')}</ul></details>`;
}

function hypothesisCard(h) {
  const responses = (state.developResponses || []).filter(r => r.hypothesisId === h.id && r.status === 'open');
  const lens = h.lens.length ? h.lens.map(l => `<span class="tag develop-lens">${esc(LENSES[l].label)}</span>`).join('') : '';
  return `<article class="develop-hyp status-${h.status}">
    <p class="develop-hyp-text">${esc(h.text)}</p>
    <div class="develop-hyp-meta">${h.area.projectId || h.area.domain ? `<span class="tag">${esc(areaLabel(h.area))}</span>` : ''}${lens}
      ${h.status === 'open' ? '<span class="tag">to decide</span>' : ''}</div>
    ${evidenceHTML(h)}
    ${responses.length ? `<ul class="develop-hyp-responses">${responses.map(r => `<li>${esc(RESPONSE_TYPES[r.type].label)}${r.text ? `: ${esc(r.text)}` : ''} · check ${esc(shortDate(r.success.checkAfter))}</li>`).join('')}</ul>` : ''}
    <div class="develop-actions">
      <button type="button" class="btn primary" ${act('developOpenConfirm', h.id)}>${h.status === 'open' ? 'What would help?' : '+ Response'}</button>
      <button type="button" class="btn" ${act('developOpenEdit', h.id)}>Edit</button>
      ${h.status === 'open' ? `<button type="button" class="btn" ${act('developOpenReject', h.id)}>Not it</button>`
        : `<button type="button" class="btn" ${act('developSetStatus', h.id, 'retired')}>Retire</button>`}
    </div>
  </article>`;
}

function hypothesesHTML() {
  const live = state.developHypotheses.filter(h => h.status === 'open' || h.status === 'confirmed')
    .sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.createdAt.localeCompare(a.createdAt));
  const past = state.developHypotheses.filter(h => h.status === 'rejected' || h.status === 'retired');
  return `<section class="develop-card">
    <div class="develop-card-head"><h3>Hypotheses</h3>
      <button type="button" class="btn" ${act('developOpenNew')}>+ Hypothesis</button></div>
    <p class="develop-note">Guesses about what causes friction, with the evidence. A hard situation is not a skill gap by default.</p>
    ${live.length ? live.map(hypothesisCard).join('') : '<p class="develop-note">None yet. Start from your reflection or from what the data shows.</p>'}
    ${past.length ? `<details class="develop-past"><summary>Rejected or retired (${past.length})</summary><ul>${past.map(h =>
      `<li>${esc(h.text)}${h.rejectReason ? ` <em>· ${esc(h.rejectReason)}</em>` : ''}
        <button type="button" class="btn develop-link" ${act('developSetStatus', h.id, 'open')}>Reopen</button></li>`).join('')}</ul></details>` : ''}
  </section>`;
}

function responsesHTML() {
  const open = (state.developResponses || []).filter(r => r.status === 'open');
  if (!open.length) return '';
  return `<section class="develop-card">
    <h3>What you are trying</h3>
    <ul class="develop-list">${open.map(r => {
      const tasks = r.taskIds.map(x => state.tasks.find(t => t.id === x)).filter(Boolean);
      return `<li class="develop-response"><span><strong>${esc(RESPONSE_TYPES[r.type].label)}</strong>${r.text ? ` · ${esc(r.text)}` : ''}
          ${r.success.text ? `<span class="develop-sub">Better when: ${esc(r.success.text)}</span>` : ''}
          ${tasks.length ? `<span class="develop-sub">${tasks.map(t => `${t.done ? '✓ ' : ''}${esc(t.name)}`).join(' · ')}</span>` : ''}
          ${r.type === 'train' ? `<span class="develop-sub">${esc(TRACKS[r.track])} · ${r.weeklyMinutes} min a week in ${r.sessions} session${r.sessions === 1 ? '' : 's'}${dojoLine(r)}</span>` : ''}
          <span class="develop-sub">Check on ${esc(shortDate(r.success.checkAfter))}</span></span>
        <span class="develop-row-actions">
          <button type="button" class="btn" ${act('developOpenCheck', r.id)}>Check now</button>
          <button type="button" class="btn" ${act('developSetResponse', r.id, 'dropped')}>Drop</button></span></li>`;
    }).join('')}</ul></section>`;
}

/** "· Dojo: 3 sessions, 90 min" from dojo/progress.json, when Dojo has logged anything for this order. */
function dojoLine(r) {
  const p = state.dojoProgress && state.dojoProgress.orders && state.dojoProgress.orders[r.id];
  if (!p) return '';
  const sessions = Array.isArray(p.sessions) ? p.sessions : [];
  const mins = sessions.reduce((n, x) => n + (Number(x.minutes) || 0), 0);
  return ` · Dojo: ${sessions.length} session${sessions.length === 1 ? '' : 's'}, ${mins} min${p.status ? ` (${p.status})` : ''}`;
}

function budgetHTML() {
  const use = budgetUse();
  const total = state.developSettings.weeklyMinutes;
  const h = m => (m / 60).toFixed(m % 60 ? 1 : 0);
  const anyTrain = state.developResponses.some(r => r.type === 'train' && r.status === 'open');
  return `<section class="develop-card develop-budget">
    <div class="develop-card-head"><h3>Training budget</h3>
      <button type="button" class="btn develop-link" ${act('developOpenBudget')}>Edit</button></div>
    <p class="develop-note">${h(total)} h a week. Only for gaps you judged to be capability.</p>
    <ul class="develop-budget-rows">${use.map(u => {
      const pct = u.budget ? Math.min(100, Math.round(u.planned / u.budget * 100)) : 0;
      const over = u.planned > u.budget;
      return `<li><span class="develop-budget-name">${esc(TRACKS[u.track])}</span>
        <span class="meter ${over ? 'over' : ''}" role="img" aria-label="${u.planned} of ${u.budget} minutes planned"><i style="width:${pct}%"></i></span>
        <span class="develop-sub">${u.planned} / ${u.budget} min planned · ${u.done} done this week</span></li>`;
    }).join('')}</ul>
    ${anyTrain ? '' : '<p class="develop-sub">Nothing planned. A training starts from a hypothesis: What would help? → Train it.</p>'}
  </section>`;
}

function signalsHTML(signals) {
  const groups = signals.groups.filter(g => g.total > 0).slice(0, 8);
  return `<section class="develop-card">
    <h3>What the data shows</h3>
    <p class="develop-note">Last 4 weeks (since ${esc(shortDate(signals.from))}): counts only, not causes.</p>
    ${groups.length ? `<ul class="develop-signals">${groups.map(g => `<li>
        <span class="develop-signal-area">${esc(areaLabel(g))}</span>
        <span class="develop-signal-counts">${esc(signalSummary(g))}</span>
        <span class="develop-sub">${esc(coverageNote(g))}</span>
        <button type="button" class="btn develop-link" ${act('developHypothesisFromSignal', g.key)}>+ Hypothesis</button>
      </li>`).join('')}</ul>`
      : '<p class="develop-note">No slips, repeat deferrals, failed or partial outcomes, or draining tasks in this period.</p>'}
    <p class="develop-sub">Timed or rated for length: ${signals.totals.timed} of ${signals.totals.done} finished. The timer, or Shorter / As planned / Longer when you check off a bigger task, shows whether things take longer than planned.</p>
  </section>`;
}

function leverageHTML() {
  const lno = typeof deps.weekLnoStats === 'function' ? deps.weekLnoStats() : null;
  if (!lno) return '';
  const hours = m => (m / 60).toFixed(m % 60 ? 1 : 0);
  return `<section class="develop-card">
    <h3>Leverage this week</h3>
    ${lno.total ? `<div class="meter" role="img" aria-label="${lno.pct}% of scheduled time"><i style="width:${lno.pct}%"></i></div>
      <p class="develop-note">${lno.pct}% of your scheduled time is Leverage work (${hours(lno.lMins)}h of ${hours(lno.total)}h).</p>`
      : '<p class="develop-note">Nothing is scheduled this week yet.</p>'}
  </section>`;
}

function legacyHTML() {
  const skills = state.skills || [];
  if (!skills.length) return '';
  return `<details class="develop-card develop-legacy"><summary>Old skills list (${skills.length})</summary>
    <p class="develop-note">From the earlier Develop. Turn one into a hypothesis if it still matters.</p>
    <ul class="develop-list">${skills.map(s => `<li><span>${esc(s.name)}</span>
      <span class="develop-row-actions"><button type="button" class="btn develop-link" ${act('developSkillToHypothesis', s.id)}>Turn into hypothesis</button>
      <button type="button" class="btn develop-link" ${act('removeSkill', s.id)} aria-label="Remove ${esc(s.name)}">Remove</button></span></li>`).join('')}</ul>
  </details>`;
}

// ---------- sheets ----------

function openSheet(state0) { sheet = state0; renderSheet(); }
export function developCloseSheet() {
  sheet = null;
  document.getElementById('develop-sheet')?.remove();
}
function commit() {
  deps.save();
  renderDevelop();
  if (typeof deps.renderDashboard === 'function') deps.renderDashboard();
}

function renderSheet() {
  if (!sheet) return;
  let el = document.getElementById('develop-sheet');
  if (!el) {
    el = document.createElement('div');
    el.id = 'develop-sheet';
    el.className = 'dash-edit-sheet';
    document.body.appendChild(el);
  }
  const body = SHEETS[sheet.kind] ? SHEETS[sheet.kind]() : '';
  el.innerHTML = `<div class="dash-edit-backdrop" ${act('developCloseSheet')}></div>
    <div class="dash-edit-panel develop-panel" role="dialog" aria-label="Develop">${body}</div>`;
  el.querySelector('textarea, input[type="text"]')?.focus();
}

const head = title => `<div class="dash-edit-head"><strong>${esc(title)}</strong>
  <button type="button" class="btn" ${act('developCloseSheet')}>Close</button></div>`;
const val = sel => (document.querySelector(sel) || {}).value || '';

const SHEETS = {
  reflection() {
    const r = state.developReflections.find(x => x.week === sheet.week) || {};
    const field = (k, label, ph) => `<label class="plan-field">${label}<textarea id="dv-${k}" rows="2" placeholder="${esc(ph)}">${esc(r[k] || '')}</textarea></label>`;
    return head(`Week ${sheet.week}`)
      + field('hard', 'What was hard?', 'A conversation, a task, a decision')
      + field('draining', 'What drained you?', 'People, setup, workload, a kind of work')
      + field('outOfDepth', 'Where did you feel out of your depth?', 'Something you did not know how to do')
      + `<div class="plan-step-actions"><button type="button" class="btn primary" ${act('developSaveReflection')}>Save</button></div>`;
  },
  hypothesis() {
    const h = sheet.hid && hyp(sheet.hid);
    const text = h ? h.text : (sheet.prefill || '');
    return head(h ? 'Edit hypothesis' : 'New hypothesis')
      + `<label class="plan-field">What might be going on?<textarea id="dv-text" rows="3" placeholder="e.g. Client calls drain me because they run over and have no agenda">${esc(text)}</textarea></label>`
      + (sheet.area ? `<p class="develop-note">Area: ${esc(areaLabel(sheet.area))}</p>` : '')
      + (sheet.evidence && sheet.evidence.length ? `<p class="develop-note">Evidence attached: ${esc(sheet.evidence.map(e => e.summary).join(' · '))}</p>` : '')
      + (h && h.originalText ? `<p class="develop-sub">First written as: ${esc(h.originalText)}</p>` : '')
      + `<div class="plan-step-actions"><button type="button" class="btn primary" ${act('developSaveHypothesis')}>Save</button></div>`;
  },
  reject() {
    const h = hyp(sheet.hid);
    return head('Not it')
      + `<p class="develop-note">${esc(h ? h.text : '')}</p>`
      + `<label class="plan-field">Why not? (optional)<input type="text" id="dv-reason" placeholder="e.g. That week was an exception" /></label>`
      + `<div class="plan-step-actions"><button type="button" class="btn primary" ${act('developSaveReject')}>Reject</button></div>`;
  },
  confirm() {
    const h = hyp(sheet.hid);
    if (!h) return head('Hypothesis');
    if (sheet.step === 'lens') {
      return head("What's behind this?")
        + `<p class="develop-note">${esc(h.text)}</p>
        <p class="develop-sub">Pick any that fit, or none if you are not sure. This only orders the options on the next step.</p>
        <div class="develop-lens-pick">${Object.entries(LENSES).map(([k, l]) => `<label class="develop-lens-opt">
          <input type="checkbox" name="dv-lens" value="${k}" ${sheet.lens.includes(k) ? 'checked' : ''} ${actOn('change', 'developToggleLens', k, '$checked')} />
          <span><strong>${l.label}</strong> ${esc(l.hint)}<em>e.g. ${esc(l.example)}</em></span></label>`).join('')}</div>
        <label class="plan-field">Why you think so (optional)<input type="text" id="dv-lensnote" value="${esc(sheet.lensNote || '')}" /></label>
        <div class="plan-step-actions"><button type="button" class="btn primary" ${act('developLensNext')}>Next</button></div>`;
    }
    const types = responseTypesFor(sheet.lens);
    const trainFull = openTrainCount() >= MAX_TRAIN;
    const type = sheet.type;
    const needsText = type && type !== 'monitor' && type !== 'recover';
    const track = sheet.track || 'knowledge';
    return head('What would help?')
      + `<p class="develop-note">${esc(h.text)}</p>
      <div class="develop-types">${types.map(t => {
        const off = t === 'train' && (!TRAIN_ENABLED || trainFull);
        const why = t === 'train' ? (!TRAIN_ENABLED ? ' · coming next' : trainFull ? ` · ${MAX_TRAIN} already open` : '') : '';
        return `<button type="button" class="btn ${type === t ? 'primary' : ''}" ${off ? 'disabled' : ''} ${act('developPickType', t)}>${esc(RESPONSE_TYPES[t].label)}${why}</button>`;
      }).join('')}</div>
      ${needsText ? `<label class="plan-field">What exactly?<input type="text" id="dv-rtext" value="${esc(sheet.rtext || '')}" placeholder="${esc(RESPONSE_HINTS[type] || '')}" /></label>` : ''}
      ${type === 'delegate' ? '<label class="plan-field">To whom? (optional: sets it on the open tasks in the evidence)<input type="text" id="dv-who" /></label>' : ''}
      ${type === 'recover' ? '<p class="develop-sub">Plans the break after each open task in the evidence.</p>' : ''}
      ${type === 'train' ? `<div class="plan-field">Track
          <div class="develop-types">${Object.entries(TRACKS).map(([k, l]) => `<button type="button" class="btn ${track === k ? 'primary' : ''}" ${act('developPickTrack', k)}>${l}</button>`).join('')}</div></div>
        <label class="plan-field">Minutes a week<input type="number" id="dv-minutes" min="15" step="15" inputmode="numeric" value="${suggestedMinutes(track)}" /></label>
        <label class="plan-field">Sessions a week<input type="number" id="dv-sessions" min="1" max="7" inputmode="numeric" value="${sheet.sessions || DEFAULT_SESSIONS}" /></label>
        <p class="develop-sub">Adds that many Learn tasks this week (you pick the times) and sends the order to Dojo. ${budgetLeftText(track)}</p>` : ''}
      ${type ? `<label class="plan-field">It is better when… (optional)<input type="text" id="dv-success" value="${esc(sheet.success || '')}" placeholder="e.g. Calls stop running over" /></label>
        <label class="plan-field">Check on<input type="date" id="dv-check" value="${formatYmd(addDaysLocal(new Date(), CHECK_AFTER_DAYS))}" /></label>
        <div class="plan-step-actions"><button type="button" class="btn" ${act('developLensBack')}>Back</button>
          <button type="button" class="btn primary" ${act('developSaveResponse')}>Start</button></div>`
      : `<div class="plan-step-actions"><button type="button" class="btn" ${act('developLensBack')}>Back</button></div>`}`;
  },
  check() {
    const r = resp(sheet.rid);
    if (!r) return head('Check');
    const h = hyp(r.hypothesisId);
    const current = r.success.areaKey ? areaTotal(computeSignals(state.tasks), r.success.areaKey) : null;
    const nums = r.success.baseline != null && current != null
      ? `<p class="develop-note">Signals in that area, last 4 weeks: ${r.success.baseline} when you started, ${current} now. Counts can mislead; your judgement decides.</p>` : '';
    return head('Did it help?')
      + `<p class="develop-note">${esc(h ? h.text : '')}</p>
      <p class="develop-sub">${esc(RESPONSE_TYPES[r.type].label)}${r.text ? `: ${esc(r.text)}` : ''}${r.success.text ? ` · better when: ${esc(r.success.text)}` : ''}</p>
      ${nums}
      <div class="develop-types">${['better', 'same', 'worse', 'unsure'].map(v =>
        `<button type="button" class="btn ${sheet.verdict === v ? 'primary' : ''}" ${act('developPickVerdict', v)}>${{ better: 'Better', same: 'About the same', worse: 'Worse', unsure: 'Not sure yet' }[v]}</button>`).join('')}</div>
      <label class="plan-field">Note (optional)<input type="text" id="dv-cnote" /></label>
      <div class="plan-step-actions">
        <button type="button" class="btn" ${act('developSaveCheck', 'keep')}>Keep going</button>
        <button type="button" class="btn" ${act('developSaveCheck', 'drop')}>Try something else</button>
        <button type="button" class="btn primary" ${act('developSaveCheck', 'close')}>Done with it</button></div>`;
  },
};

function budgetLeftText(track) {
  const u = budgetUse().find(x => x.track === track);
  if (!u) return '';
  const left = u.budget - u.planned;
  return left > 0 ? `${left} min of the ${TRACKS[track]} budget left.` : `The ${TRACKS[track]} budget is used up; this goes over it.`;
}

SHEETS.budget = function budget() {
  const s = state.developSettings;
  const pct = k => `<label class="plan-field">${TRACKS[k]} %<input type="number" id="dv-split-${k}" min="0" max="100" inputmode="numeric" value="${s.split[k]}" /></label>`;
  return head('Training budget')
    + `<label class="plan-field">Hours a week<input type="number" id="dv-hours" min="0" step="0.5" inputmode="decimal" value="${s.weeklyMinutes / 60}" /></label>`
    + Object.keys(TRACKS).map(pct).join('')
    + '<p class="develop-sub">The split should add up to 100.</p>'
    + `<div class="plan-step-actions"><button type="button" class="btn primary" ${act('developSaveBudget')}>Save</button></div>`;
};

const RESPONSE_HINTS = {
  environment: 'e.g. Move client calls to Tue/Thu afternoons',
  clarify: 'e.g. Agree scope and who decides with the client',
  reduce: 'e.g. Apply to 5 targeted roles a week, not 15',
  delegate: 'e.g. Bookkeeping goes to the accountant',
  ask: 'e.g. Ask a friend for a mock system-design interview',
  train: 'e.g. Graph algorithms, 3 sessions a week',
};

// ---------- actions ----------

export function developOpenReflection(week) { openSheet({ kind: 'reflection', week: week || isoWeek(today()) }); }
export function developSaveReflection() {
  saveReflection(sheet.week, { hard: val('#dv-hard'), draining: val('#dv-draining'), outOfDepth: val('#dv-outOfDepth') });
  ensureReflectionTask(formatYmd(addDaysLocal(parseYmd(sundayOfWeek(sheet.week)), 1)));
  developCloseSheet();
  commit();
}
export function developSetSunday(on) {
  ensureDevelop();
  state.developSettings.sundayReflection = !!on;
  if (on) ensureReflectionTask();
  // Off: remove the upcoming, unfinished reflection task; finished ones stay as history.
  else state.tasks = state.tasks.filter(t => !(t.developReflection && !t.done && t.date >= today()));
  commit();
}
export function developOpenNew() { openSheet({ kind: 'hypothesis' }); }
export function developOpenEdit(hid) { openSheet({ kind: 'hypothesis', hid }); }
export function developHypothesisFromSignal(key) {
  const signals = computeSignals(state.tasks);
  const g = signals.groups.find(x => x.key === key);
  if (!g) return;
  openSheet({ kind: 'hypothesis', area: { projectId: g.projectId, domain: g.domain, activity: g.activity },
    evidence: evidenceFromGroup(g, signals), source: 'signal' });
}
export function developHypothesisFromReflection(rid) {
  const r = state.developReflections.find(x => x.id === rid);
  if (!r) return;
  const parts = [['hard', r.hard], ['drained me', r.draining], ['out of my depth', r.outOfDepth]].filter(p => p[1]);
  openSheet({ kind: 'hypothesis', source: 'reflection', prefill: '',
    evidence: [{ kind: 'reflection', reflectionId: r.id, summary: parts.map(([k, v]) => `${k}: ${v}`).join(' · ') }] });
}
export function developSaveHypothesis() {
  const text = val('#dv-text').trim();
  if (!text) return;
  if (sheet.hid) editHypothesis(sheet.hid, text);
  else addHypothesis({ text, area: sheet.area || {}, source: sheet.source || 'owner', evidence: sheet.evidence || [] });
  developCloseSheet();
  commit();
}
export function developOpenReject(hid) { openSheet({ kind: 'reject', hid }); }
export function developSaveReject() {
  setHypothesisStatus(sheet.hid, 'rejected', val('#dv-reason'));
  developCloseSheet();
  commit();
}
export function developSetStatus(hid, status) { setHypothesisStatus(hid, status); commit(); }
export function developOpenConfirm(hid) {
  const h = hyp(hid);
  if (!h) return;
  openSheet({ kind: 'confirm', hid, step: 'lens', lens: [...h.lens], lensNote: h.lensNote, type: null });
}
export function developToggleLens(k, on) {
  sheet.lens = on ? [...new Set([...sheet.lens, k])] : sheet.lens.filter(x => x !== k);
}
export function developLensNext() {
  sheet.lensNote = val('#dv-lensnote');
  setLens(sheet.hid, sheet.lens, sheet.lensNote);
  sheet.step = 'type';
  renderSheet();
}
export function developLensBack() { sheet.step = 'lens'; sheet.type = null; renderSheet(); }
export function developPickTrack(k) {
  if (!TRACKS[k]) return;
  // Re-rendering would drop what was typed: carry it over (minutes restart from the new track's budget).
  Object.assign(sheet, { track: k, rtext: val('#dv-rtext'), success: val('#dv-success'), sessions: Number(val('#dv-sessions')) || null });
  renderSheet();
}
export function developOpenBudget() { openSheet({ kind: 'budget' }); }
export function developSaveBudget() {
  const split = Object.fromEntries(Object.keys(TRACKS).map(k => [k, Number(val(`#dv-split-${k}`)) || 0]));
  const sum = Object.values(split).reduce((a, b) => a + b, 0);
  if (sum !== 100) {
    const note = document.querySelector('#develop-sheet .develop-sub');
    if (note) note.textContent = `The split adds up to ${sum}; make it 100.`;
    return;
  }
  setBudget({ weeklyMinutes: Math.round((Number(val('#dv-hours')) || 0) * 60), split });
  developCloseSheet();
  commit();
}
export function developPickType(t) { sheet.type = t; renderSheet(); }
export function developSaveResponse() {
  if (!sheet.type) return;
  const r = addResponse(sheet.hid, {
    type: sheet.type, text: val('#dv-rtext'), who: val('#dv-who'), successText: val('#dv-success'),
    checkAfter: val('#dv-check') || null,
    ...(sheet.type === 'train' ? { track: sheet.track || 'knowledge', weeklyMinutes: Number(val('#dv-minutes')) || null, sessions: Number(val('#dv-sessions')) || DEFAULT_SESSIONS } : {}),
  });
  if (!r) return;
  developCloseSheet();
  commit();
}
export function developSetResponse(rid, status) { setResponseStatus(rid, status); commit(); }
export function developOpenCheck(rid) { openSheet({ kind: 'check', rid, verdict: 'unsure' }); }
export function developPickVerdict(v) { sheet.verdict = v; renderSheet(); }
export function developSaveCheck(next) {
  recordCheck(sheet.rid, { verdict: sheet.verdict, note: val('#dv-cnote'), next });
  developCloseSheet();
  commit();
}
export function developSkillToHypothesis(sid) { skillToHypothesis(sid); commit(); }

/** Checking off the Sunday reflection task opens the reflection instead of just ticking it. */
export function onReflectionTaskDone(t) {
  if (!t || !t.developReflection) return false;
  developOpenReflection(isoWeek(t.date || today()));
  return true;
}
