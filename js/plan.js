/** 01 Organize — single-screen triage + batches + merge projects. */
import {
  state, esc, newTask, isTopLevelTask,
} from './state.js';
import { domainLabel, normalizeDomainId } from './domains.js';
import {
  ensureProjectsMigrated, ensureProjectForDomain,
  mergeProjects, listMergeCandidates,
} from './projects.js';
import { createGroup, addTaskToGroup, applyGroupSchedule, listGroups, ensureGroups } from './groups.js';
import { deps } from './deps.js';
import { placeInInterval, weekdayNameFromYmd, stampActivityFromBlock, DAY_INTERVALS } from './blocks.js';
import { renderImportHealth, renderImportWeek } from './import-plan.js';
import { singleCardHTML, commitSchedule, decidedFields } from './plan-card.js';
import { ensureSubtasks, takeFocusSubtaskId } from './plan-subtasks.js';
import { act } from './actions.js';
import { renderSomedayPanel } from './someday.js';

export {
  planToggleDraining, planAddBuffer, planRemoveBuffer,
  planAddSubtask, planSubtaskKey, planUpdateSubtask, planRemoveSubtask,
} from './plan-subtasks.js';

export {
  planComboOpen, planComboFilter, planComboBlur, planComboPickFromEl, planComboPickDown, planComboPick, planComboKey,
} from './plan-combo.js';

export { planMoreToggle, planStartBlocking, planDelegateVia, planPickAssignee } from './plan-card.js';

export {
  importWeeklyPlanFile,
  renderImportHealth,
  importWeekStep,
  importWeeklyPlanRows,
  importWeeklyPlanJson,
  parseCsvText,
  importDuplicateAction,
  importReportClose,
  exportWeekReview,
} from './import-plan.js';

function untagedTasks() {
  return state.tasks.filter(t => t.status !== 'someday' && !t.triaged && isTopLevelTask(t));
}

/** The task on the card: the one being edited, the one picked from the list, or the first to sort. */
export function currentPlanTask() {
  if (state.planEditId) {
    return state.tasks.find(t => t.id === state.planEditId) || null;
  }
  const list = untagedTasks();
  // Remembered by id: a sync that adds or removes tasks must not swap the card under your hands.
  const t = list.find(x => x.id === state.planPickId) || list[0] || null;
  state.planPickId = t ? t.id : null;
  return t;
}

/** A card in the to-sort list: sort that one next. */
export function planPickTask(id) {
  state.planPickId = id;
  renderPlanWizard();
  showCard();
}

function showCard() {
  document.querySelector('#plan-wizard .plan-q')?.scrollIntoView({ block: 'nearest' });
}

export function planStartEdit(id) {
  state.planEditId = id;
  deps.save();
  renderPlan();
  showCard();
}

/** Leave the edit card; when it was opened from Act, go back there. */
function endEdit() {
  const back = state.planEditBack;
  state.planEditId = null;
  state.planEditBack = null;
  deps.save();
  renderPlan();
  if (back) deps.switchPhase(back);
}

export function planStopEdit() { endEdit(); }

export function planSetActivity(activity) {
  const t = currentPlanTask();
  if (!t) return;
  t.activity = activity;
  t.lane = activity;
  t.activitySource = 'manual';
  deps.save();
  renderPlanWizard();
}

export function planScheduleChanged(changed) {
  const t = currentPlanTask();
  if (!t) return;
  const ymd = document.getElementById('plan-ymd')?.value || '';
  let interval = document.getElementById('plan-interval')?.value || '';
  // Picking a day while When is "Leave open" means "that day": without a time the task would be
  // unscheduled and the Day select would jump back, so take the first window with room.
  if (changed === 'day' && ymd && !interval) interval = firstOpenInterval(t, ymd);
  if (!interval || !ymd) {
    placeInInterval(t, '', '');
  } else {
    placeInInterval(t, ymd, interval);
    leaveBacklogIfPlaced(t);
  }
  deps.save();
  renderPlanWizard();
  if (typeof deps.renderDashboard === 'function') deps.renderDashboard();
}

function firstOpenInterval(t, ymd) {
  const dur = Math.max(15, Number(t.duration) || 30);
  const busy = state.tasks
    .filter(x => x.id !== t.id && x.date === ymd && x.start)
    .map(x => { const [h, m] = x.start.split(':').map(Number); return [h * 60 + m, h * 60 + m + (Number(x.duration) || 30)]; });
  const fits = i => {
    for (let m = i.startMin; m + dur <= i.endMin; m += 15) {
      if (!busy.some(([a, b]) => m < b && m + dur > a)) return true;
    }
    return false;
  };
  return (DAY_INTERVALS.find(fits) || DAY_INTERVALS[0]).id;
}

export function planSaveEdit() {
  const t = currentPlanTask();
  if (!t) return;
  commitDomainProject(t);
  commitParent(t);
  commitSchedule(t);
  leaveBacklogIfPlaced(t);
  t.triaged = true;
  endEdit();
  if (typeof deps.renderDashboard === 'function') deps.renderDashboard();
}

/** A backlog task that gets a day and a time is no longer parked. */
function leaveBacklogIfPlaced(t) {
  if (t.status !== 'someday' || !t.date || !t.start) return;
  Object.assign(t, { status: 'todo', reviewAt: null, reviewSkips: 0, deleteCandidate: false });
}

export function markTriaged(t) {
  if (t) t.triaged = true;
}

export function addSingleOnEnter(e) { if (e.key === 'Enter') addSingle(); }

export function addSingle() {
  const inp = document.getElementById('single-input');
  const val = inp && inp.value.trim();
  if (!val) return;
  state.tasks.push(newTask(val));
  if (inp) inp.value = '';
  deps.save();
  renderPlan();
}

export function toggleBulk() {
  const el = document.getElementById('bulk-area');
  if (!el) return;
  el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

export function importBulk() {
  const lines = (document.getElementById('bulk-input')?.value || '').split('\n').map(l => l.trim()).filter(Boolean);
  lines.forEach(name => state.tasks.push(newTask(name)));
  const bulk = document.getElementById('bulk-input');
  if (bulk) bulk.value = '';
  toggleBulk();
  deps.save();
  renderPlan();
}

export function deleteTask(id) {
  state.tasks.forEach(t => { if (t.parentId === id) t.parentId = null; });
  state.tasks = state.tasks.filter(t => t.id !== id);
  if (state.planEditId === id) state.planEditId = null;
  if (state.dashEditId === id) state.dashEditId = null;
  deps.save();
  renderPlan();
}

function progressHTML() {
  const left = untagedTasks().length;
  if (!left) return '';
  const total = state.tasks.filter(t => t.status !== 'someday' && isTopLevelTask(t)).length;
  const pct = Math.round(((total - left) / total) * 100);
  return `<div class="plan-progress">
    <div class="plan-progress-bar"><i style="width:${pct}%"></i></div>
    <span>${left} ${left === 1 ? 'task' : 'tasks'} to sort</span>
  </div>`;
}

export function parentTaskLabel(parentId) {
  if (!parentId) return '';
  const p = state.tasks.find(x => x.id === parentId);
  return p ? p.name : '';
}

export function wouldCreateParentCycle(taskId, parentId) {
  if (!parentId || !taskId) return false;
  if (parentId === taskId) return true;
  let cur = state.tasks.find(x => x.id === parentId);
  const seen = new Set([taskId]);
  while (cur) {
    if (seen.has(cur.id)) return true;
    seen.add(cur.id);
    if (!cur.parentId) break;
    cur = state.tasks.find(x => x.id === cur.parentId);
  }
  return false;
}

export function planPatch(partial) {
  const t = currentPlanTask();
  if (!t) return;
  Object.assign(t, partial);
  if ('lno' in partial) {
    t.lt = t.lno === 'L' ? true : t.lno === 'N' ? false : null;
  }
  if (partial.size === 'mid' || partial.size === 'complex') ensureSubtasks(t);
  if (partial.note != null) t.note = String(partial.note);
  if (partial.blockingNote != null) t.blockingNote = String(partial.blockingNote);
  if (partial.blocking === false) t.blockingNote = '';
  deps.save();
  renderPlanWizard();
}

/**
 * Project combo: store the pick on the task right away. Any other button on the card re-renders it,
 * so a project that only lived in the input would be lost.
 */
export function planProjectCommit(id, name) {
  const t = currentPlanTask();
  if (!t) return;
  const pid = id && id !== '__create__'
    ? id
    : String(name || '').trim() ? ensureProjectForDomain(t.domain || 'Personal', name) : null;
  if (!pid || t.projectId === pid) return;
  t.project = pid;
  t.projectId = pid;
  deps.save();
}

export function planDomainChanged(dom) {
  const t = currentPlanTask();
  if (!t) return;
  t.domain = normalizeDomainId(dom) || 'Personal';
  // Clear project when domain changes — user re-picks / creates in new domain
  t.project = null;
  t.projectId = null;
  deps.save();
  renderPlanWizard();
}

/** The other tasks still to sort, as cards. A sorted task leaves this tab: it lives on Act and Plan. */
function toSortListHTML(current) {
  const rest = untagedTasks().filter(t => !current || t.id !== current.id);
  if (!rest.length) return '';
  return `<div class="plan-task-list">
    <div class="section-label">Also to sort</div>
    <div class="task-cards">${rest.map(t => `<button type="button" class="task-tile" ${act('planPickTask', t.id)}>
      <span class="task-tile-name">${esc(t.name)}</span>
      ${decidedFields(t).domain ? `<span class="task-tile-meta">${esc(domainLabel(t.domain))}</span>` : ''}
    </button>`).join('')}</div>
  </div>`;
}

export function renderPlanWizard() {
  const root = document.getElementById('plan-wizard');
  if (!root) return;
  try {
    const editing = !!state.planEditId;
    const t = currentPlanTask();
    if (editing && !t) {
      state.planEditId = null;
    }
    const cardTask = currentPlanTask();
    let card = '';
    if (cardTask && (editing || !cardTask.triaged)) {
      card = singleCardHTML(cardTask);
    } else if (!editing) {
      card = '<div class="empty-state">Every task is sorted. Sorted tasks are on Act.</div>';
    }
    root.innerHTML = (editing ? '' : progressHTML()) + card + (editing ? '' : toSortListHTML(cardTask));
    const focusId = takeFocusSubtaskId();
    if (focusId) {
      const inp = root.querySelector(`.subtask-input[data-sid="${focusId}"]`);
      if (inp) { inp.focus(); inp.select?.(); }
    }
  } catch (e) {
    console.error('renderPlanWizard', e);
    root.innerHTML = `${progressHTML()}<div class="empty-state">This task could not be shown. The browser console has the details.</div>`;
  }
}

function commitDomainProject(t) {
  const domRaw = document.getElementById('plan-domain')?.value
    || document.getElementById('plan-domain-q')?.value;
  const dom = normalizeDomainId(domRaw) || t.domain || 'Personal';
  t.domain = dom;

  const selected = document.getElementById('plan-project')?.value || '';
  const typed = (document.getElementById('plan-project-q')?.value || '').trim();
  if (selected && selected !== '__create__') {
    t.project = selected;
    t.projectId = selected;
  } else if (typed) {
    const pid = ensureProjectForDomain(dom, typed);
    t.project = pid;
    t.projectId = pid;
  } else if (!t.projectId) {
    const pid = ensureProjectForDomain(dom, domainLabel(dom));
    t.project = pid;
    t.projectId = pid;
  }
  const note = document.getElementById('plan-note');
  if (note) t.note = note.value.trim();
  const blockingNote = document.getElementById('plan-blocking-note');
  if (blockingNote) t.blockingNote = blockingNote.value.trim();
  else if (!t.blocking) t.blockingNote = '';
  stampActivityFromBlock(t);
}

function commitParent(t) {
  const raw = document.getElementById('plan-parent')?.value || '';
  const parentId = raw || null;
  if (parentId && wouldCreateParentCycle(t.id, parentId)) {
    t.parentId = null;
    return;
  }
  t.parentId = parentId;
}

function advance() {
  const t = currentPlanTask();
  if (t) markTriaged(t);
  state.planPickId = null;
  deps.save();
  renderPlan();
}

export function planFinish(mode) {
  const t = currentPlanTask();
  if (!t) return;
  commitDomainProject(t);
  commitParent(t);
  const day = (weekdayNameFromYmd(document.getElementById('plan-ymd')?.value) || 'monday').toLowerCase();
  const slot = 'afternoon';

  if (mode === 'auto') {
    // One button: a batch if one was picked or named, else the day and time if a time was picked.
    const wantsBatch = !!(document.getElementById('plan-group')?.value || (document.getElementById('plan-group-name')?.value || '').trim());
    mode = wantsBatch ? 'batch' : document.getElementById('plan-interval')?.value ? 'slot' : 'none';
  }
  if (mode === 'none') {
    placeInInterval(t, '', '');
  } else if (mode === 'slot') {
    commitSchedule(t);
    if (!t.duration) t.duration = 30;
  } else if (mode === 'batch') {
    let gid = document.getElementById('plan-group')?.value;
    if (!gid) {
      const name = (document.getElementById('plan-group-name')?.value || '').trim() || 'Batch';
      const g = createGroup({ name, preferredDay: day, preferredStart: slot, taskIds: [t.id] });
      gid = g.id;
    } else {
      addTaskToGroup(gid, t.id);
      const g = listGroups().find(x => x.id === gid);
      if (g) {
        g.preferredDay = day;
        g.preferredStart = slot;
      }
    }
    applyGroupSchedule(gid);
  }
  advance();
}

export function renderMergePanel() {
  const el = document.getElementById('merge-projects-panel');
  if (!el) return;
  const cands = listMergeCandidates();
  if (cands.length < 2) {
    el.innerHTML = '<p class="dash-inbox-empty">Need at least two projects to merge.</p>';
    return;
  }
  const opts = cands.map(c =>
    `<option value="${c.id}">${esc(c.name)} (${c.taskCount}) · ${(c.domains || []).join(', ')}</option>`
  ).join('');
  el.innerHTML = `
    <div class="section-label">Merge projects</div>
    <p class="bulk-hint">Pick a survivor, then sources to absorb. Tasks move; empty customs are removed.</p>
    <div class="merge-grid">
      <label>Survivor<select id="merge-survivor">${opts}</select></label>
      <label>Absorb (multi)
        <select id="merge-sources" multiple size="6">${opts}</select>
      </label>
    </div>
    <button type="button" class="btn primary" ${act('runMergeProjects')}>Merge</button>
    <p id="merge-msg" class="bulk-hint"></p>`;
}

export function runMergeProjects() {
  const survivor = document.getElementById('merge-survivor')?.value;
  const srcSel = document.getElementById('merge-sources');
  const sources = srcSel ? [...srcSel.selectedOptions].map(o => o.value) : [];
  const msg = document.getElementById('merge-msg');
  const res = mergeProjects(survivor, sources);
  if (msg) msg.textContent = res.ok ? `Merged ${res.merged} into survivor.` : (res.error || 'Merge failed');
  deps.save();
  renderMergePanel();
  if (typeof deps.renderDashboard === 'function') deps.renderDashboard();
}

export function renderPlan() {
  ensureProjectsMigrated();
  ensureGroups();
  renderPlanWizard();
  renderSomedayPanel();
  renderMergePanel();
  renderImportHealth();
  renderImportWeek();
  const batches = document.getElementById('plan-batches');
  if (batches) {
    const gs = listGroups();
    batches.innerHTML = gs.length
      ? `<div class="section-label">Batches</div>
        <ul class="plan-batch-list">${gs.map(g => {
          const n = g.taskIds.length;
          const win = g.preferredDay ? `${g.preferredDay} ${g.preferredStart || ''}` : 'no time set';
          return `<li><strong>${esc(g.name)}</strong>, ${n} ${n === 1 ? 'task' : 'tasks'}, ${esc(win)}
            <button type="button" class="btn" ${act('applyGroupSchedule', g.id)}>Schedule the batch</button></li>`;
        }).join('')}</ul>`
      : '';
  }
}

export function renderTriage() { renderPlan(); }
export function setLNO(id, val) {
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  t.lno = val === 'L' || val === 'N' || val === 'O' ? val : null;
  deps.save();
  renderPlan();
}
export function toggleDraining(id) {
  const t = state.tasks.find(x => x.id === id);
  if (t) { t.draining = !t.draining; deps.save(); renderPlan(); }
}

// Legacy no-ops kept for any stray onclick
export function planWizardBack() {}
export function planSetSize(size) { planPatch({ size }); }
export function planSetLNO(val) { planPatch({ lno: val }); }
export function planSetBlocking(val) { planPatch({ blocking: val }); }
export function planCommitBlocking() { planFinish('none'); }
export function planCommitDomain() { planFinish('none'); }
export function planScheduleUnscheduled() { planFinish('none'); }
export function planScheduleSlot() { planFinish('slot'); }
export function planScheduleBatch() { planFinish('batch'); }
