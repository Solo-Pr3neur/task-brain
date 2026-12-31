/**
 * Act → Needs you: everything waiting on a decision, in one list with one count. Slipped tasks,
 * backlog items due for review, and assistant work that finished or failed. Each item carries its
 * own decisions, so nothing hides behind a collapsed panel.
 */
import { state, esc, dayLabel } from './state.js';
import { slippedTasks } from './blocks.js';
import { somedayDue } from './someday.js';
import { taskAgentStatus } from './agent-core.js';
import { domainLabel, domainDotHTML, normalizeDomainId } from './domains.js';
import { act } from './actions.js';
import { getProject } from './projects.js';
import { openDashEdit, openFullCard } from './dashboard-edit.js';

/** The items, most urgent first: slipped (most misses first), then reviews, then assistant results. */
export function needsYouItems() {
  const items = [];
  slippedTasks().forEach(t => items.push({ kind: 'slipped', t }));
  somedayDue().forEach(t => items.push({ kind: 'review', t }));
  state.tasks
    .filter(t => t.assignee === 'ai' && !t.done && t.status !== 'someday')
    .forEach(t => {
      const s = taskAgentStatus(t, state.agentResults).state;
      if (s === 'ready' || s === 'failed') items.push({ kind: s === 'ready' ? 'result' : 'failed', t });
    });
  return items;
}

const btn = (label, attrs, main = false) =>
  `<button type="button" class="pill ${main ? 'pill-main' : ''}"${attrs}>${esc(label)}</button>`;

/** Text of an item: a click opens its details in place, so you can decide without leaving the list. */
function textHTML(t, kindHTML) {
  const open = state.needsOpenId === t.id;
  return `<button type="button" class="needs-text" aria-expanded="${open}" ${act('needsToggle', t.id)}>
      <span class="needs-kind">${kindHTML}</span>
      <span class="needs-name">${domainDotHTML(normalizeDomainId(t.domain))}${esc(t.name)}<span class="needs-chevron" aria-hidden="true"></span></span>
    </button>`;
}

function detailsHTML(t) {
  if (state.needsOpenId !== t.id) return '';
  const project = getProject(t.projectId || t.project);
  const subs = (t.subtasks || []).filter(s => s.text);
  const facts = [
    project && esc(project.name),
    t.duration && `${esc(t.duration)} min`,
    t.date && `planned ${esc(dayLabel(t.date))}${t.start ? ` at ${esc(t.start)}` : ''}`,
    t.missed && t.missed.length && `missed ${t.missed.map(d => esc(dayLabel(d))).join(', ')}`,
  ].filter(Boolean).join(' · ');
  return `<div class="needs-details">
      ${facts ? `<p class="needs-facts">${facts}</p>` : ''}
      ${t.note ? `<p class="needs-note">${esc(t.note)}</p>` : '<p class="needs-facts">No note yet.</p>'}
      ${subs.length ? `<ul>${subs.map(s => `<li>${esc(s.text)}</li>`).join('')}</ul>` : ''}
      <button type="button" class="pill" ${act('needsEdit', t.id)}>Edit</button>
    </div>`;
}

export function needsToggle(id) {
  state.needsOpenId = state.needsOpenId === id ? null : id;
  renderNeedsYou();
  // The list is redrawn: keep the keyboard on the item that was pressed.
  document.querySelector(`[data-needs-id="${CSS.escape(id)}"] .needs-text`)?.focus({ preventScroll: true });
}

/** A parked task opens the full card, which can also take it out of the backlog. */
export function needsEdit(id) {
  const t = state.tasks.find(x => x.id === id);
  if (t && t.status === 'someday') openFullCard(id); else openDashEdit(id);
}

function itemHTML({ kind, t }) {
  const where = t.domain ? domainLabel(t.domain) : 'No domain';
  if (kind === 'slipped') {
    const n = t.missed.length;
    return `<div class="needs-item" data-needs-id="${esc(t.id)}">
      ${textHTML(t, `${n === 1 ? 'Slipped once' : n === 2 ? 'Slipped twice' : `Slipped ${n} times`}, now on <span class="num">${esc(t.date || 'no day')}</span> · ${esc(where)}`)}
      <div class="needs-actions">
        ${btn('Done', act('toggleTaskDone', t.id, true))}
        ${btn('Pick a day', act('openDeferMenu', t.id, '$event'), true)}
        ${btn('Backlog', act('slippedToSomeday', t.id))}
        ${btn('Delete', act('somedayDelete', t.id))}
      </div>${detailsHTML(t)}
    </div>`;
  }
  if (kind === 'review') {
    return `<div class="needs-item" data-needs-id="${esc(t.id)}">
      ${textHTML(t, `Backlog review${t.deleteCandidate ? ', pushed back 3 times' : ''} · ${esc(where)}`)}
      <div class="needs-actions">
        ${btn('Done', act('toggleTaskDone', t.id, true))}
        ${btn('Schedule', act('openDeferMenu', t.id, '$event'), true)}
        ${btn('Delegate', act('somedayDelegate', t.id))}
        ${btn('Ask again in 2 weeks', act('somedayDefer', t.id))}
        ${btn('Delete', act('somedayDelete', t.id))}
      </div>${detailsHTML(t)}
    </div>`;
  }
  return `<div class="needs-item" data-needs-id="${esc(t.id)}">
      ${textHTML(t, `${kind === 'result' ? 'Assistant finished' : 'Assistant run failed'}`)}
    <div class="needs-actions">${btn(kind === 'result' ? 'See result' : 'See what happened', act('openDelegatedPanel'), true)}</div>${detailsHTML(t)}
  </div>`;
}

/** Act's right column shows one view at a time: Domains (the board) or Needs you. */
export function setBoardView(view) {
  state.boardView = view === 'needs' ? 'needs' : 'domains';
  renderNeedsYou();
}

export function renderNeedsYou() {
  const el = document.getElementById('needs-you');
  if (!el) return;
  const items = needsYouItems();
  const view = state.boardView === 'needs' ? 'needs' : 'domains';
  const panel = document.getElementById('dash-board-panel');
  if (panel) panel.dataset.view = view;
  const sw = document.getElementById('board-switch');
  if (sw) {
    sw.innerHTML = [['domains', 'Domains', ''], ['needs', 'Needs you', items.length ? `<span class="panel-count attention">${items.length}</span>` : '']]
      .map(([v, l, extra]) => `<button type="button" role="tab" aria-selected="${v === view}" class="seg-tab ${v === view ? 'active' : ''}" ${act('setBoardView', v)}>${l}${extra}</button>`)
      .join('');
  }
  const onBoard = state.dashMobileScreen === 'board';
  const setTab = (tab, on) => { tab?.classList.toggle('active', on); tab?.setAttribute('aria-selected', String(on)); };
  setTab(document.getElementById('dash-tab-day'), !onBoard);
  setTab(document.getElementById('dash-tab-domains'), onBoard && view === 'domains');
  const needsTab = document.getElementById('dash-tab-needs');
  if (needsTab) {
    setTab(needsTab, onBoard && view === 'needs');
    needsTab.innerHTML = `Needs you${items.length ? ` <span class="panel-count attention">${items.length}</span>` : ''}`;
  }
  el.innerHTML = items.length
    ? `<div class="needs-list">${items.map(itemHTML).join('')}</div>`
    : '<p class="dash-inbox-empty">Nothing needs you right now.</p>';
}

/** Open the Delegated panel and bring it into view (from "See result"). */
export function openDelegatedPanel() {
  if (state.boardView === 'needs') setBoardView('domains');
  const panel = document.getElementById('delegated-panel');
  const details = panel && panel.closest('details');
  if (details) details.open = true;
  if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
