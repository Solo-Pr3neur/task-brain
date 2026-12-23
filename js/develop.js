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
import {
  ensureDevelop, hyp, RESPONSE_TYPES, isoWeek, today, LENSES, areaLabel, shortDate, TRACKS,
} from './develop-model.js';
import { checksDue, budgetUse } from './develop-training.js';
import { state, esc } from './state.js';
import { deps } from './deps.js';
import { act, actOn } from './actions.js';
import { computeSignals, signalSummary, coverageNote } from './develop-signals.js';
export {
  LENSES, RESPONSE_TYPES, MAX_TRAIN, TRAIN_ENABLED, TRACKS, DEFAULT_SESSIONS, CHECK_AFTER_DAYS,
  DEFAULT_SETTINGS, normalizeHypothesis, normalizeResponse, normalizeReflection, normalizeCheck,
  normalizeDevelopSettings, applyDevelopPayload, ensureDevelop, isoWeek, sundayOf, responseTypesFor,
  addHypothesis, evidenceFromGroup, editHypothesis, setHypothesisStatus, setLens, openTrainCount,
  addResponse, setResponseStatus, areaLabel,
} from './develop-model.js';
export {
  weekDays, trackBudget, budgetUse, suggestedMinutes, ensureTrainBlocks, setBudget, checksDue, recordCheck,
  saveReflection, REFLECTION_START, ensureReflectionTask, skillToHypothesis,
} from './develop-training.js';
export {
  developCloseSheet, developOpenReflection, developSaveReflection, developSetSunday, developOpenNew,
  developOpenEdit, developHypothesisFromSignal, developHypothesisFromReflection, developSaveHypothesis,
  developOpenReject, developSaveReject, developSetStatus, developOpenConfirm, developToggleLens,
  developLensNext, developLensBack, developPickTrack, developOpenBudget, developSaveBudget,
  developPickType, developSaveResponse, developSetResponse, developOpenCheck, developPickVerdict,
  developSaveCheck, developSkillToHypothesis, onReflectionTaskDone,
} from './develop-sheets.js';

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
