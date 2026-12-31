/** Dashboard board: domain columns, task rows and their meta line. */
import { IMPORTANCE_LABEL } from './dashboard.js';
import {
  LANES, parseYmd, esc, chipControlsHTML, state, todayYmd, formatYmd, addDaysLocal, mondayOnOrBefore,
  isTopLevelTask, childTasksOf, ensureTimerTick, dayLabel,
} from './state.js';
import {
  domainDotHTML, normalizeDomainId, allDomains, domainStyleVar, toggleDomainCollapsed,
  setAllDomainsCollapsed, addCustomDomain,
} from './domains.js';
import { ACTIVITIES, getProject } from './projects.js';
import { deps } from './deps.js';
import { renderDashEditSheet } from './dashboard-edit.js';
import { doneBoxHTML, deferButtonHTML } from './defer.js';
import { blockersOf, isLocked } from './outcome.js';
import { actOn, act, stop } from './actions.js';
import { taskDetailsHTML } from './task-details.js';

export function chipHTML(t) {
  return boardRowHTML(t);
}

function activityLabel(activityId) {
  const id = activityId || 'act';
  return (ACTIVITIES.find(a => a.id === id) || LANES.find(a => a.id === id))?.label || id;
}

function weekdayShort(ymd) {
  const d = parseYmd(ymd);
  return d ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : '';
}

/** One quiet line under the task name: project · importance · when · who · slipped · lock. */
function metaLineHTML(t, { showActivity = false, day = false } = {}) {
  const proj = getProject(t.projectId || t.project);
  const parts = [];
  if (showActivity) parts.push(esc(activityLabel(t.activity || t.lane || 'act')));
  if (proj) parts.push(esc(proj.name));
  if (t.lno) parts.push(esc(IMPORTANCE_LABEL[t.lno] || t.lno));
  if (t.date) {
    const wd = day ? dayLabel(t.date) : weekdayShort(t.date);
    parts.push(t.start ? `${esc(wd)} <span class="num">${esc(t.start)}</span>` : esc(wd));
  }
  if (t.assignee === 'person') parts.push(`→ ${esc(t.delegateTo || 'someone')}${t.delegateVia ? ` (${esc(t.delegateVia)})` : ''}`);
  if (t.assignee === 'ai') parts.push('Assistant');
  if (!t.done && t.missed && t.missed.length) {
    parts.push(`<span class="meta-warn" title="Missed on ${esc(t.missed.join(', '))}">slipped ×${t.missed.length}</span>`);
  }
  if (!t.done) {
    const b = blockersOf(t);
    if (b.length) {
      parts.push(`<span class="meta-lock" title="Waits on: ${esc(b.map(x => x.name).join(', '))}">🔒 waits on ${esc(b[0].name)}${b.length > 1 ? ` +${b.length - 1}` : ''}</span>`);
    }
  }
  return parts.join(' · ');
}

export function boardRowHTML(t, { nested = false, showActivity = false, day = false } = {}) {
  const scheduled = !!(t.start && t.date);
  const running = !!t.timerStartedAt;
  const meta = metaLineHTML(t, { showActivity, day });
  const open = state.boardOpenId === t.id;
  // The text has the button role but is no <button>: Firefox can't start a drag from one.
  return `<div class="board-row ${nested ? 'board-row-child' : ''} ${scheduled ? 'scheduled' : ''} ${t.done ? 'done' : ''} ${!t.done && isLocked(t) ? 'locked' : ''} ${running ? 'timer-running' : ''}"
      draggable="true" data-id="${t.id}"
      ${actOn('dragstart', 'dashChipDragStart', '$event')} ${actOn('dragend', 'dashChipDragEnd', '$event')}
      ${act('dashRowClick', '$event',t.id)}>
    <div class="board-row-main">
      <div class="board-row-text" role="button" tabindex="0" aria-expanded="${open}" ${actOn('keydown', 'boardRowKey', '$event', t.id)}>
        <span class="board-row-name">${domainDotHTML(taskDomain(t))}${esc(t.name)}<span class="chevron" aria-hidden="true"></span></span>
        ${meta ? `<span class="board-row-meta">${meta}</span>` : ''}
      </div>
    </div>
    <div class="board-row-controls card-actions"${stop('pointerdown', 'click')}>
      ${chipControlsHTML(t)}${doneBoxHTML(t)}${deferButtonHTML(t)}
    </div>
  </div>${open ? taskDetailsHTML(t) : ''}`;
}

export function dashRowClick(e, id) {
  if (e.target.closest('input, button, .chip-actions, .board-row-controls')) return;
  toggleBoardRow(id);
}

export function boardRowKey(e, id) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  toggleBoardRow(id);
}

/** One row open at a time. The board is redrawn, so the keyboard goes back to the row that was pressed. */
function toggleBoardRow(id) {
  state.boardOpenId = state.boardOpenId === id ? null : id;
  deps.renderProjectBoard();
  document.querySelector(`#dash-board-panel .board-row[data-id="${CSS.escape(id)}"] .board-row-text`)?.focus({ preventScroll: true });
}

export function setDashActivityFilter(id) {
  state.dashActivityFilter = id || 'all';
  deps.renderProjectBoard();
}

export function taskDomain(t) {
  const d = normalizeDomainId(t.domain);
  if (d) return d;
  const p = getProject(t.projectId || t.project);
  if (p) return normalizeDomainId(p.domain) || (p.domains && p.domains[0]) || 'Personal';
  return null;
}

function domainHasTasks(domainId) {
  return state.tasks.some(t => t.status !== 'someday' && taskDomain(t) === domainId);
}

function isCollapsed(domainId) {
  if (Array.isArray(state.collapsedDomains)) {
    return state.collapsedDomains.includes(domainId);
  }
  // Default: every domain shown; empty ones fold into the "Nothing this week" line.
  return false;
}

function matchesActivityFilter(t) {
  const f = state.dashActivityFilter || 'all';
  if (f === 'all') return true;
  const kind = t.activity || t.lane || 'act';
  if (f === 'learn') return kind === 'learn';
  if (f === 'research') return kind === 'research';
  return kind === f;
}

const IMP_RANK = { L: 0, N: 1, O: 2 };

/** Today first, then date ascending, undated last; ties: Leverage, Neutral, Overhead, none; then name. */
function boardSort(a, b) {
  const today = todayYmd();
  const ta = a.date === today ? 0 : 1, tb = b.date === today ? 0 : 1;
  if (ta !== tb) return ta - tb;
  const da = a.date || '9999-99-99', db = b.date || '9999-99-99';
  if (da !== db) return da < db ? -1 : 1;
  if (a.date && b.date && (a.start || '') !== (b.start || '')) return (a.start || '99') < (b.start || '99') ? -1 : 1;
  const ia = IMP_RANK[a.lno] ?? 3, ib = IMP_RANK[b.lno] ?? 3;
  if (ia !== ib) return ia - ib;
  return String(a.name || '').localeCompare(String(b.name || ''));
}

/** Domain chip: show or hide that domain's column (and close the add-domain form). */
export function toggleDomainChip(id) { toggleAddDomain(false); toggleDomainCol(id); }

/** Keys in the new-domain input: Enter adds it, Escape closes the form. */
export function newDomainKey(e) {
  if (e.key === 'Enter') { e.preventDefault(); addDomainFromForm(); }
  else if (e.key === 'Escape') toggleAddDomain(false);
}

export function toggleAddDomain(open) {
  const bar = document.querySelector('.board-toolbar');
  const inp = document.getElementById('new-domain-input');
  if (!bar) return;
  const on = open === undefined ? !bar.classList.contains('adding') : !!open;
  bar.classList.toggle('adding', on);
  const btn = document.getElementById('add-domain-chip');
  if (btn) btn.setAttribute('aria-expanded', String(on));
  if (on && inp) inp.focus();
  if (!on && inp) { inp.value = ''; inp.placeholder = 'New domain…'; }
}

/** Domains whose "+ N later" list is open; kept across redraws. */
const laterOpen = new Set();
export function boardLaterToggle(id, open) { if (open) laterOpen.add(id); else laterOpen.delete(id); }

export function renderProjectBoard() {
  const board = document.getElementById('project-board');
  if (!board) return;
  // Act is about this week: tasks dated after Sunday (deferred, planned ahead) stay on Plan until their week.
  const weekEnd = formatYmd(addDaysLocal(mondayOnOrBefore(new Date()), 6));
  const later = t => !!t.date && t.date > weekEnd;
  const visible = (list) => list.filter(t => !later(t) && !(state.hideDone && t.done));
  const activities = ACTIVITIES.length ? ACTIVITIES : LANES;
  const domains = allDomains();
  const filter = state.dashActivityFilter || 'all';
  const showActivity = filter === 'all';

  const rootsOf = dom => visible(state.tasks.filter(t =>
    t.status !== 'someday' && isTopLevelTask(t) && taskDomain(t) === dom.id && matchesActivityFilter(t)
  )).sort(boardSort);
  const rowsFor = roots => roots.map(t => {
    const kids = visible(childTasksOf(t.id).filter(matchesActivityFilter)).sort(boardSort);
    return boardRowHTML(t, { showActivity }) + kids.map(c => boardRowHTML(c, { nested: true, showActivity })).join('');
  }).join('');

  // One control row: a chip per domain (click to show or hide it).
  const strip = document.getElementById('domain-chip-strip');
  if (strip) {
    strip.innerHTML = domains.map(dom => {
      const hidden = isCollapsed(dom.id);
      const count = rootsOf(dom).length;
      return `<button type="button" class="domain-chip ${hidden ? 'is-hidden' : ''}" data-domain="${dom.id}" style="${domainStyleVar(dom.id)}"
          aria-pressed="${!hidden}" ${act('toggleDomainChip', dom.id)} title="${hidden ? 'Show' : 'Hide'} ${esc(dom.label)}">
        <span class="project-dot"></span>
        <span class="domain-chip-label">${esc(dom.label)}</span>
        <span class="domain-count">${count}</span>
      </button>`;
    }).join('');
  }

  // Activity buttons sit next to Domains / Needs you. One picked = that kind of work across all
  // domains (batch mode); clicking it again goes back to the domain cards.
  const filterEl = document.getElementById('activity-filter');
  if (filterEl) {
    filterEl.innerHTML = activities.map(a =>
      `<button type="button" class="seg-tab ${filter === a.id ? 'active' : ''}" aria-pressed="${filter === a.id}"
        ${act('setDashActivityFilter', filter === a.id ? 'all' : a.id)}>${esc(activityLabel(a.id))}</button>`
    ).join('');
  }

  const pickedDoms = domains.filter(d => !isCollapsed(d.id));
  // An activity with no domain picked means that activity everywhere, not an empty board.
  const shownDoms = !showActivity && !pickedDoms.length ? domains : pickedDoms;
  let body = '';
  if (!shownDoms.length) {
    body = '<div class="dash-inbox-empty">All domains hidden. Click a chip above to show one.</div>';
  } else if (!showActivity) {
    // Batch mode: one flat list across the shown domains.
    const roots = shownDoms.flatMap(rootsOf).sort(boardSort);
    const n = roots.length;
    body = `<div class="project-col act-batch">
      <div class="act-batch-head">${esc(activityLabel(filter))} · ${n} task${n === 1 ? '' : 's'} this week</div>
      <div class="domain-task-rows">${rowsFor(roots) || '<div class="dash-inbox-empty domain-empty">Nothing this week.</div>'}</div>
    </div>`;
  } else {
    const empty = [];
    const cards = shownDoms.map(dom => {
      const roots = rootsOf(dom);
      if (!roots.length) { empty.push(dom.label); return ''; }
      const laterTasks = state.tasks.filter(t => t.status !== 'someday' && !t.done && isTopLevelTask(t) && taskDomain(t) === dom.id && later(t)).sort(boardSort);
      const laterNote = laterTasks.length
        ? `<details class="board-later" ${laterOpen.has(dom.id) ? 'open' : ''}${actOn('toggle', 'boardLaterToggle', dom.id, '$open')}>
            <summary title="Dated after this week">+ ${laterTasks.length} later</summary>
            ${laterTasks.map(t => boardRowHTML(t, { showActivity, day: true })).join('')}</details>` : '';
      return `<div class="project-col domain-col domain-stack" data-domain="${dom.id}" style="${domainStyleVar(dom.id)}"
          ${actOn('dragover', 'boardDragOver', '$event')} ${actOn('dragleave', 'boardDragLeave', '$event')}
          ${actOn('drop', 'dropOnDomainStack', '$event')}>
        <div class="act-dom-head">
          <span class="project-dot"></span>
          <span class="domain-toggle-label">${esc(dom.label)}</span>
          <span class="domain-count">${roots.length}</span>
        </div>
        <div class="domain-task-rows">${rowsFor(roots)}</div>${laterNote}
      </div>`;
    }).join('');
    body = cards + (empty.length ? `<div class="act-nothing">Nothing this week: ${empty.map(esc).join(', ')}</div>` : '');
  }

  board.innerHTML = body;

  const inbox = visible(state.tasks.filter(t => !taskDomain(t) && t.status !== 'someday' && isTopLevelTask(t)));
  const inboxEl = document.getElementById('dash-inbox-chips');
  if (inboxEl) {
    inboxEl.innerHTML = inbox.length
      ? inbox.map(t => boardRowHTML(t)).join('')
      : '<div class="dash-inbox-empty">Tasks without a domain land here. Click a row for details, or drag onto the day calendar to schedule.</div>';
  }
  const toggle = document.getElementById('hide-done-toggle');
  if (toggle) toggle.checked = state.hideDone;
  ensureTimerTick();
  if (state.dashEditId) renderDashEditSheet();
}

export function dropOnDomainStack(e) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  const id = e.dataTransfer.getData('application/x-task-id') || e.dataTransfer.getData('text/plain') || state.dashDragId;
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  t.domain = e.currentTarget.dataset.domain;
  deps.save();
  deps.renderDashboard();
}

export function toggleDomainCol(domainId) {
  // Materialize default into array on first toggle
  if (!Array.isArray(state.collapsedDomains)) {
    state.collapsedDomains = [];
  }
  toggleDomainCollapsed(domainId);
  deps.save();
  deps.renderProjectBoard();
}

export function expandAllDomains() {
  setAllDomainsCollapsed(false);
  deps.save();
  deps.renderProjectBoard();
}

export function collapseAllDomains() {
  setAllDomainsCollapsed(true);
  deps.save();
  deps.renderProjectBoard();
}

export function addDomainFromForm() {
  const inp = document.getElementById('new-domain-input');
  const label = (inp && inp.value || '').trim();
  const res = addCustomDomain(label);
  if (!res.ok) {
    if (inp) { inp.focus(); inp.placeholder = res.error || 'Name required…'; }
    return;
  }
  toggleAddDomain(false);
  // Expand newly added domain
  if (Array.isArray(state.collapsedDomains)) {
    state.collapsedDomains = state.collapsedDomains.filter(id => id !== res.id);
  }
  deps.save();
  deps.renderDashboard();
}

export function dropOnDomainLane(e) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  const id = e.dataTransfer.getData('application/x-task-id') || e.dataTransfer.getData('text/plain') || state.dashDragId;
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  t.domain = e.currentTarget.dataset.domain;
  t.lane = e.currentTarget.dataset.lane;
  t.activity = e.currentTarget.dataset.lane === 'research' ? 'research' : e.currentTarget.dataset.lane;
  deps.save();
  deps.renderDashboard();
}
