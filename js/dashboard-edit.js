/** Today: the task edit sheet (name, domain, project, activity, day, time of day, duration). */
import { state, esc, ensureDashCalDate, setTaskDone } from './state.js';
import { allDomains, normalizeDomainId } from './domains.js';
import { ACTIVITIES, projectsInDomain, ensureProjectForDomain } from './projects.js';
import { deps } from './deps.js';
import { DAY_INTERVALS, KEEP_TIME, intervalForTask, placeInInterval, placementUnchanged, isTaskDay } from './blocks.js';
import { renderDashboard } from './dashboard.js';
import { blockerCandidates } from './outcome.js';
import { act, actOn } from './actions.js';

export function openDashEdit(id) {
  state.dashEditId = id;
  renderDashEditSheet();
}

/** What the open sheet's fields hold; compared with `opened` to know whether anything was changed. */
let opened = '';
function sheetValues() {
  return JSON.stringify([...document.querySelectorAll('#dash-edit-sheet :is(input, select, textarea)')]
    .map(f => (f.type === 'checkbox' ? f.checked : f.value)));
}
function sheetDirty() {
  return !!document.getElementById('dash-edit-sheet') && sheetValues() !== opened;
}

/** Any edit: say so on the way out, so "Cancel" is never a surprise. */
export function dashEditTouched() {
  const cancel = document.getElementById('de-cancel');
  if (cancel) cancel.textContent = sheetDirty() ? 'Discard changes' : 'Cancel';
  if (!sheetDirty()) { const msg = document.getElementById('de-msg'); if (msg) msg.textContent = ''; }
}

/** Tapping outside, Close and Escape: with unsaved changes the sheet stays, and says why. */
export function dashEditLeave() {
  if (!sheetDirty()) { closeDashEdit(); return; }
  const msg = document.getElementById('de-msg');
  if (!msg) return;
  msg.textContent = 'Not saved yet. Save, or discard the changes.';
  msg.scrollIntoView({ block: 'nearest' });
}

export function dashEditKey(e) {
  if (e.key === 'Escape') dashEditLeave();
}

/** The full card (importance, size, who does it, subtasks) lives on Organize; saving there comes back here. */
export function dashEditAllFields() {
  const id = state.dashEditId;
  if (sheetDirty()) saveDashEdit(); else closeDashEdit();
  openFullCard(id);
}

export function openFullCard(id) {
  if (!state.tasks.some(t => t.id === id)) return;
  state.planEditId = id;
  state.planEditBack = 'dashboard';
  deps.switchPhase('plan');
  window.scrollTo?.(0, 0);
}

export function closeDashEdit() {
  state.dashEditId = null;
  const el = document.getElementById('dash-edit-sheet');
  if (el) el.remove();
}

export function saveDashEdit() {
  const t = state.tasks.find(x => x.id === state.dashEditId);
  if (!t) { closeDashEdit(); return; }
  const name = document.getElementById('de-name')?.value.trim();
  if (name) t.name = name;
  const dom = normalizeDomainId(document.getElementById('de-domain')?.value) || t.domain || 'Personal';
  t.domain = dom;
  const projRaw = (document.getElementById('de-project')?.value || '').trim();
  if (projRaw) {
    const existing = projectsInDomain(dom).find(p => p.id === projRaw || p.name.toLowerCase() === projRaw.toLowerCase());
    const pid = existing ? existing.id : ensureProjectForDomain(dom, projRaw);
    t.project = pid;
    t.projectId = pid;
  }
  const activity = document.getElementById('de-activity')?.value || 'act';
  t.activity = activity;
  t.lane = activity === 'research' ? 'research' : activity;
  t.note = (document.getElementById('de-note')?.value || '').trim();
  const waits = document.getElementById('de-waits');
  if (waits) t.blockedBy = waits.value ? [waits.value] : [];
  const becameDone = setTaskDone(t, !!document.getElementById('de-done')?.checked) && t.done;
  const ymd = document.getElementById('de-ymd')?.value || '';
  const interval = document.getElementById('de-interval')?.value || '';
  const dur = parseInt(document.getElementById('de-duration')?.value || '', 10);
  if (Number.isFinite(dur) && dur > 0) t.duration = dur;
  // Only re-place when the user changed the day or the window; otherwise a rename would move the task
  // to the first free minute of its window (or clear it, if it sits outside every window).
  if (!placementUnchanged(t, ymd, interval)) {
    if (!interval || !ymd) placeInInterval(t, '', '');
    else placeInInterval(t, ymd, interval);
  }
  deps.save();
  closeDashEdit();
  deps.renderDashboard();
  if (becameDone && typeof window.onTaskDoneMaybeOutcome === 'function') window.onTaskDoneMaybeOutcome(t);
}

export function renderDashEditSheet() {
  let el = document.getElementById('dash-edit-sheet');
  if (!state.dashEditId) {
    if (el) el.remove();
    return;
  }
  const t = state.tasks.find(x => x.id === state.dashEditId);
  if (!t) { closeDashEdit(); return; }
  // Already open: a background refresh must not wipe what is being typed.
  if (el && el.dataset.taskId === t.id) return;
  const domain = normalizeDomainId(t.domain) || 'Personal';
  const projects = projectsInDomain(domain);
  const pid = t.projectId || t.project || '';
  const activity = t.activity || t.lane || 'act';
  const scheduled = !!(t.date && t.start);
  const schedMode = scheduled ? 'exact' : 'none';
  if (!el) {
    el = document.createElement('div');
    el.id = 'dash-edit-sheet';
    document.body.appendChild(el);
  }
  el.className = 'dash-edit-sheet';
  el.dataset.taskId = t.id;
  el.innerHTML = `
    <div class="dash-edit-backdrop" ${act('dashEditLeave')}></div>
    <div class="dash-edit-panel" role="dialog" aria-modal="true" aria-label="Edit task" tabindex="-1"
      ${actOn('input', 'dashEditTouched')}${actOn('keydown', 'dashEditKey', '$event')}>
      <div class="dash-edit-head">
        <strong>Edit task</strong>
        <button type="button" class="btn" ${act('dashEditLeave')}>Close</button>
      </div>
      <label class="plan-field">Name
        <input type="text" id="de-name" value="${esc(t.name)}" />
      </label>
      <div class="plan-row plan-row-2">
        <label class="plan-field">Domain
          <select id="de-domain">${allDomains().map(d =>
            `<option value="${esc(d.id)}" ${d.id === domain ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}
          </select>
        </label>
        <label class="plan-field">Project
          <select id="de-project">
            <option value="">—</option>
            ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
        </label>
      </div>
      <label class="plan-field">Activity
        <select id="de-activity">${ACTIVITIES.map(a =>
          `<option value="${a.id}" ${a.id === activity ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}
        </select>
      </label>
      <div class="plan-field">Schedule
        ${dashPlacementHTML(t)}
      </div>
      ${waitsOnHTML(t)}
      <label class="plan-field">Note
        <textarea id="de-note" rows="3">${esc(t.note || '')}</textarea>
      </label>
      <label class="dash-edit-done"><input type="checkbox" id="de-done" ${t.done ? 'checked' : ''} /> Done</label>
      <div class="plan-step-actions">
        <button type="button" class="btn primary" ${act('saveDashEdit')}>Save</button>
        <button type="button" class="btn" id="de-cancel" ${act('closeDashEdit')}>Cancel</button>
        <button type="button" class="btn dash-edit-all" ${act('dashEditAllFields')} title="Importance, size, who does it, subtasks. Saves what you changed here first.">All fields</button>
      </div>
      <p class="dash-edit-msg" id="de-msg" role="status"></p>
    </div>`;
  opened = sheetValues();
  el.querySelector('.dash-edit-panel')?.focus({ preventScroll: true });
}

/** "Waits on": the task stays locked (no next up, 🔒 on the board) until that one is done. */
function waitsOnHTML(t) {
  const cur = (t.blockedBy || [])[0] || '';
  const opts = blockerCandidates(t);
  const gone = cur && !opts.some(o => o.id === cur) ? state.tasks.find(x => x.id === cur) : null;
  return `<label class="plan-field">Waits on
    <select id="de-waits">
      <option value="">— nothing</option>
      ${gone ? `<option value="${esc(gone.id)}" selected>${esc(gone.name)}${gone.done ? ' (done)' : ''}</option>` : ''}
      ${opts.map(o => `<option value="${esc(o.id)}" ${o.id === cur ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
    </select>
  </label>`;
}

function dashPlacementHTML(t) {
  const ymd = t.date || ensureDashCalDate();
  const cur = t.date ? intervalForTask(t) : '';
  const exact = t.date && t.start && !cur;
  const open = isTaskDay(ymd);
  return `<div class="plan-pair">
    <label class="plan-field">Day
      <input type="date" id="de-ymd" value="${esc(ymd)}" />
    </label>
    <label class="plan-field">When
      <select id="de-interval">
        ${exact ? `<option value="${KEEP_TIME}" selected>Keep ${esc(t.start)}</option>` : ''}
        <option value="">Leave open</option>
        ${DAY_INTERVALS.map(i => `<option value="${i.id}" title="${esc(i.focus)}" ${i.id === cur ? 'selected' : ''}>${esc(i.label)} · ${esc(i.focus)}</option>`).join('')}
      </select>
    </label>
    <label class="plan-field">Duration
      <select id="de-duration">
        ${[15, 30, 60, 180].map(n => `<option value="${n}" ${Number(t.duration) === n ? 'selected' : ''}>${n} min</option>`).join('')}
      </select>
    </label>
  </div>${open ? '' : '<p class="bulk-hint">That day is not a work or sprint day. Pick another day, or leave it open.</p>'}`;
}
