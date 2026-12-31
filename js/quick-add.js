/** Adding tasks: the field on Organize, a pasted list, the ⋯ menu, and the + on the other tabs. */
import { state, newTask } from './state.js';
import { deps } from './deps.js';

const el = id => document.getElementById(id);

/** One name per line, without the bullets, numbers and check boxes that come along with a copied list. */
export function linesToNames(text) {
  return String(text || '').split(/\r?\n/)
    .map(l => l.replace(/^\s*(?:[-*•–]\s+|\d{1,3}[.)]\s+)?(?:\[[ xX]?\]\s*)?/, '').trim())
    .filter(Boolean);
}

function addNames(names) {
  names.forEach(name => state.tasks.push(newTask(name)));
  deps.save();
  deps.render();
}

export function addSingleOnEnter(e) { if (e.key === 'Enter') addSingle(); }
export function addSingle() {
  const inp = el('single-input');
  const name = inp && inp.value.trim();
  if (!name) return;
  inp.value = '';
  addNames([name]);
}

/** A pasted list opens the several-tasks box to check it first; a single line pastes as usual. */
export function addPaste(e) {
  const names = linesToNames(e.clipboardData && e.clipboardData.getData('text/plain'));
  if (names.length < 2) return;
  e.preventDefault();
  openBulk(names.join('\n'));
}

export function openBulk(text) {
  el('more-menu')?.hidePopover?.();
  const area = el('bulk-area'), input = el('bulk-input');
  if (!area || !input) return;
  area.hidden = false;
  if (typeof text === 'string') input.value = [input.value.trim(), text].filter(Boolean).join('\n');
  bulkCount();
  input.focus();
}
export function closeBulk() {
  const area = el('bulk-area'), input = el('bulk-input');
  if (input) input.value = '';
  if (area) area.hidden = true;
  el('single-input')?.focus();
}
export function bulkCount() {
  const n = linesToNames(el('bulk-input')?.value).length;
  const btn = el('bulk-add');
  if (btn) btn.textContent = n ? `Add ${n} ${n === 1 ? 'task' : 'tasks'}` : 'Add tasks';
}
export function importBulk() {
  const names = linesToNames(el('bulk-input')?.value);
  if (!names.length) return;
  closeBulk();
  addNames(names);
}

export function pickPlanFile() { el('week-plan-file')?.click(); }

export function quickAddOnEnter(e) { if (e.key === 'Enter') quickAdd(); }
/** Stays open, so a few thoughts can go in one after another. */
export function quickAdd() {
  const inp = el('quick-input');
  const name = inp && inp.value.trim();
  if (!name) return;
  inp.value = '';
  addNames([name]);
  deps.renderDashboard();
  const msg = el('quick-msg');
  if (msg) msg.textContent = `Added “${name}”. Sort it on Organize.`;
  inp.focus();
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  // The menu opens under its button; on a phone the stylesheet makes it a sheet at the bottom.
  document.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open' || !e.target) return;
    if (e.target.id === 'quick-add') { const m = el('quick-msg'); if (m) m.textContent = ''; }
    if (e.target.id !== 'more-menu') return;
    const r = document.querySelector('.more-btn').getBoundingClientRect();
    e.target.style.setProperty('--menu-top', `${r.bottom + window.scrollY + 6}px`);
    e.target.style.setProperty('--menu-right', `${document.documentElement.clientWidth - r.right}px`);
  }, true);
}
