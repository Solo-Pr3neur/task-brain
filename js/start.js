/**
 * Short start: three questions for someone who opens Shijin for the first time. Each has an answer filled in,
 * so Next is enough. The answers count as this device's defaults, not as edits: when the device is connected to
 * an existing plan later, that plan's domains and year win. Only the tasks written here are the user's own work.
 */
import { state, newTask, esc, normalizeWorkSchedule } from './state.js';
import { deps } from './deps.js';
import { act, actOn } from './actions.js';
import { addCustomDomain } from './domains.js';
import { linesToNames } from './quick-add.js';
import { getPersistPayload } from './storage.js';
import { markClean } from './merge.js';
import { boxOn } from './box-sync.js';
import { defaultDomains, domainKey } from './upgrade.js';

const LS_OPEN = 'tb-start-open';
const SUGGESTED = ['Work', 'Personal', 'Family', 'Health', 'Home', 'Study', 'Side project'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const STEPS = 3;

let step = 1;
let answers = null;
let error = '';

const freshAnswers = () => ({
  options: [...SUGGESTED], domains: defaultDomains().map(d => d.label),
  week: { startWeekday: 0, startHour: 9, endWeekday: 4, endHour: 17 }, mind: '',
});
const box = () => document.getElementById('start');
const flag = on => { try { if (on) localStorage.setItem(LS_OPEN, '1'); else localStorage.removeItem(LS_OPEN); } catch (e) { /* private window */ } };
const wasOpen = () => { try { return localStorage.getItem(LS_OPEN) === '1'; } catch (e) { return false; } };

/** Open for a new plan, and again when the tab was closed halfway. Never on a device that syncs or has tasks. */
export function maybeStart(isNew) {
  const own = state.tasks.some(t => !t.developReflection) || (state.notes || []).length;
  if ((!isNew && !wasOpen()) || own || (deps.ghConnected && deps.ghConnected()) || boxOn()) { flag(false); return; }
  const el = box();
  if (!el || typeof el.showModal !== 'function') return;
  answers = freshAnswers();
  step = 1;
  flag(true);
  // Escape: enough questions. What was answered so far counts, the rest gets the usual answers.
  el.addEventListener('cancel', e => { e.preventDefault(); readForm(); finish(answers); });
  render();
  el.showModal();
  focusQuestion();
}

/** Week → problem text, or '' when it works. */
export function weekProblem(w) {
  const at = (d, h) => d * 24 + h;
  return at(w.endWeekday, w.endHour) > at(w.startWeekday, w.startHour) ? '' : 'The week has to stop after it starts.';
}

/** Put the answers into the plan. */
export function applyStart({ domains, week, mind }) {
  const colors = new Map(defaultDomains().map(d => [domainKey(d.label), d]));
  state.customDomains = [];
  domains.forEach(label => {
    const known = colors.get(domainKey(label));
    if (known) state.customDomains.push({ ...known });
    else addCustomDomain(label);
  });
  if (!state.customDomains.some(d => d.id === 'Personal')) state.customDomains.push({ ...colors.get('personal') });
  if (!weekProblem(week)) {
    const s = normalizeWorkSchedule(state.yearRhythm.workSchedule);
    state.yearRhythm.workSchedule = { long: { ...s.long, ...week }, short: { ...s.short, ...week } };
  }
  markClean(getPersistPayload());
  linesToNames(mind).forEach(name => state.tasks.push(newTask(name)));
  deps.save();
}

/* ---------- the dialog ---------- */

function readForm() {
  const el = box();
  if (!el) return;
  if (step === 1) answers.domains = [...el.querySelectorAll('input[name="start-domain"]:checked')].map(i => i.value);
  if (step === 2) el.querySelectorAll('select[data-week]').forEach(s => { answers.week[s.dataset.week] = Number(s.value); });
  if (step === 3) answers.mind = el.querySelector('textarea').value;
}

function domainsHTML() {
  return `<p id="start-hint">Each one becomes a domain with its own color. You can change them later.</p>
    <div class="start-domains">${answers.options.map(o => `<label><input type="checkbox" name="start-domain" value="${esc(o)}" ${answers.domains.includes(o) ? 'checked' : ''} /><span>${esc(o)}</span></label>`).join('')}</div>
    <div class="input-row add-row">
      <input type="text" id="start-own" maxlength="40" placeholder="Something else, like Garden club" aria-label="Another part of life" ${actOn('keydown', 'startOwnOnEnter', '$event')} />
      <button type="button" class="btn" ${act('startAddOwn')}>Add</button>
    </div>`;
}

function weekHTML() {
  const w = answers.week;
  const day = (key, label) => `<select data-week="${key}" aria-label="${label}">${DAYS.map((d, i) => `<option value="${i}" ${w[key] === i ? 'selected' : ''}>${d}</option>`).join('')}</select>`;
  const hour = (key, label) => `<select data-week="${key}" aria-label="${label}">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${w[key] === h ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select>`;
  return `<p id="start-hint">Shijin keeps work and rest apart, and shows how long is left until rest.</p>
    <div class="start-week"><span>I start on</span>${day('startWeekday', 'Day the work week starts')}${hour('startHour', 'Time the work week starts')}
      <span>and stop on</span>${day('endWeekday', 'Day the work week stops')}${hour('endHour', 'Time the work week stops')}</div>`;
}

function mindHTML() {
  return `<p id="start-hint">One thing per line. Shijin helps you sort them next.</p>
    <textarea id="start-mind" rows="6" aria-labelledby="start-title" aria-describedby="start-hint" placeholder="Call the dentist&#10;Plan the birthday&#10;Finish the report">${esc(answers.mind)}</textarea>`;
}

const QUESTIONS = ['Which parts of life do you carry?', 'When do you stop working for the week?', 'What is on your mind right now?'];

function render() {
  const el = box();
  if (!el) return;
  el.innerHTML = `<p class="start-step">${step} of ${STEPS}</p>
    <h2 id="start-title" tabindex="-1">${QUESTIONS[step - 1]}</h2>
    ${[domainsHTML, weekHTML, mindHTML][step - 1]()}
    <p class="start-error" role="alert">${esc(error)}</p>
    <div class="start-actions">
      ${step === 1 ? `<button type="button" class="btn btn-link" ${act('startHavePlan')}>I already use Shijin</button>` : `<button type="button" class="btn" ${act('startBack')}>Back</button>`}
      <span class="start-spacer"></span>
      <button type="button" class="btn" ${act('startSkip')}>Skip</button>
      <button type="button" class="btn primary" ${act('startNext')}>${step === STEPS ? 'Start' : 'Next'}</button>
    </div>`;
}

/** The question itself first, so a screen reader says it; on the last step the field, to type at once. */
function focusQuestion() { box()?.querySelector(step === STEPS ? 'textarea' : '#start-title')?.focus(); }

function go(to) { step = to; error = ''; render(); focusQuestion(); }

export function startNext() {
  readForm();
  if (step === 2 && weekProblem(answers.week)) { error = weekProblem(answers.week); render(); box().querySelector('[data-week="endWeekday"]').focus(); return; }
  if (step < STEPS) { go(step + 1); return; }
  finish(answers);
}
export function startBack() { readForm(); go(Math.max(1, step - 1)); }
/** Leaves this question at its usual answer; the others keep theirs. */
export function startSkip() {
  const usual = freshAnswers();
  if (step === 1) answers.domains = usual.domains;
  if (step === 2) answers.week = usual.week;
  if (step === 3) { answers.mind = ''; finish(answers); return; }
  go(step + 1);
}

export function startOwnOnEnter(e) { if (e.key === 'Enter') { e.preventDefault(); startAddOwn(); } }
export function startAddOwn() {
  readForm();
  const name = document.getElementById('start-own').value.trim();
  if (name) {
    const same = answers.options.find(o => domainKey(o) === domainKey(name));
    if (!same) answers.options.push(name);
    if (!answers.domains.includes(same || name)) answers.domains.push(same || name);
    render();
  }
  document.getElementById('start-own').focus();
}

/** Someone with a plan elsewhere: nothing is written here, straight to sync and Load a copy. */
export function startHavePlan() {
  close();
  deps.openData();
}

function close() { flag(false); box()?.close(); }
function finish(a) {
  applyStart(a);
  close();
  deps.render();
  deps.renderDashboard();
  deps.renderYear();
}
