/** Develop data: lenses, hypotheses, responses, normalizers. No UI. */
import { suggestedMinutes, ensureTrainBlocks } from './develop-training.js';
import { formatYmd, addDaysLocal, state, parseYmd, newTask, allProjects } from './state.js';
import { SIGNAL_LABELS, areaKey, computeSignals, areaTotal } from './develop-signals.js';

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
export const today = () => formatYmd(new Date());
export const nowIso = () => new Date().toISOString();
export const str = v => (v == null ? '' : String(v));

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

export const hyp = hid => (state.developHypotheses || []).find(h => h.id === hid);
export const resp = rid => (state.developResponses || []).find(r => r.id === rid);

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
export const shortDate = ymd => { const d = parseYmd(ymd); return d ? `${d.getDate()}.${d.getMonth() + 1}.` : ''; };
