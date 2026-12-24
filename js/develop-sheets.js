/** Develop: the edit sheets and the actions markup calls. */
import { renderDevelop } from './develop.js';
import {
  hyp, areaLabel, LENSES, responseTypesFor, openTrainCount, MAX_TRAIN, TRAIN_ENABLED, RESPONSE_TYPES,
  TRACKS, DEFAULT_SESSIONS, CHECK_AFTER_DAYS, resp, isoWeek, today, ensureDevelop, evidenceFromGroup,
  editHypothesis, addHypothesis, setHypothesisStatus, setLens, addResponse, setResponseStatus,
} from './develop-model.js';
import {
  suggestedMinutes, budgetUse, saveReflection, ensureReflectionTask, sundayOfWeek, setBudget, recordCheck,
  skillToHypothesis,
} from './develop-training.js';
import { esc, state, formatYmd, addDaysLocal, parseYmd } from './state.js';
import { deps } from './deps.js';
import { act, actOn } from './actions.js';
import { areaTotal, computeSignals } from './develop-signals.js';

let sheet = null;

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
