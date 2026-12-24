/** The import report under the Import button, with likely duplicates. */
import { renderImportHealth, weekMondayForImport } from './import-plan.js';
import { state, formatYmd } from './state.js';
import { deps } from './deps.js';
import { act } from './actions.js';

/** Warnings grouped by kind ("No priority given — set to 0"), each with the names of its rows. */
function groupReports(reports) {
  const groups = new Map();
  reports.forEach(r => {
    const m = /^(.*?) \("(.*)"\)$/.exec(r.message);
    const kind = m ? m[1] : r.message;
    if (!groups.has(kind)) groups.set(kind, { kind, level: r.level, rows: [] });
    groups.get(kind).rows.push({ row: r.row, name: m ? m[2] : '' });
  });
  return [...groups.values()];
}

/** One report section: a title, why it is there, then its items. */
const REPORT_SECTIONS = {
  error: ['Skipped', 'These rows were not imported. Fix them in the file and import again.'],
  dup: ['Possible duplicates', 'Both were imported. Choose what happens to the new one.'],
  warn: ['Best guesses', 'The file was unclear here, so the import picked a value. Open a task to change it.'],
  info: ['Filled in for you', 'Nothing to do; listed so you know where it came from.'],
};
function reportSection(level, count, body) {
  if (!count) return '';
  const [title, why] = REPORT_SECTIONS[level];
  return `<section class="import-group ${level}">
    <div class="import-group-head"><span class="import-group-title">${title}</span><span class="import-count">${count}</span></div>
    <p class="import-why">${why}</p>${body}</section>`;
}

function duplicatesHTML(dups) {
  if (!dups || !dups.length) return '';
  return reportSection('dup', dups.length, `<ul class="import-items">${dups.map(d => `<li class="import-item import-dup" id="dup-${escapeHtml(d.taskId)}">
      <span class="import-item-text"><strong>${escapeHtml(d.name)}</strong> <span class="import-sep">looks like</span> <strong>${escapeHtml(d.matchName)}</strong>${d.inFile ? ' (also in this file)' : ''}
        <span class="import-names">${escapeHtml(d.why)}</span></span>
      <span class="import-dup-actions">
        <button type="button" class="btn" ${act('importDuplicateAction', d.taskId, d.matchId, 'keep')}>Keep both</button>
        <button type="button" class="btn" ${act('importDuplicateAction', d.taskId, d.matchId, 'sub')}>Make subtask</button>
        <button type="button" class="btn" ${act('importDuplicateAction', d.taskId, d.matchId, 'skip')}>Remove new</button>
      </span></li>`).join('')}</ul>`);
}

/** Close the import report once it has been read. */
export function importReportClose() {
  const box = document.getElementById('week-plan-report');
  if (box) box.innerHTML = '';
  document.getElementById('week-plan-msg')?.focus();
}

/**
 * Resolve a flagged pair. "Remove new" also drops the task from its import record, so the
 * import accuracy count does not treat it as a correction.
 */
export function importDuplicateAction(taskId, matchId, action) {
  const li = document.getElementById(`dup-${taskId}`);
  const t = state.tasks.find(x => x.id === taskId);
  const m = state.tasks.find(x => x.id === matchId);
  let done = 'kept both';
  if (t && action === 'skip') {
    state.tasks.forEach(x => { if (x.parentId === taskId) x.parentId = null; });
    state.tasks = state.tasks.filter(x => x.id !== taskId);
    (state.imports || []).forEach(imp => { imp.taskIds = (imp.taskIds || []).filter(id => id !== taskId); });
    done = 'removed the new one';
  } else if (t && m && action === 'sub') {
    t.parentId = m.parentId || m.id;
    done = `now a subtask of ${(m.parentId && state.tasks.find(x => x.id === m.parentId)?.name) || m.name}`;
  }
  if (action !== 'keep') {
    deps.save();
    try { if (typeof deps.render === 'function') deps.render(); } catch (e) { console.warn('render after duplicate', e); }
    renderImportHealth();
  }
  if (li) {
    const actions = li.querySelector('.import-dup-actions');
    if (actions) { actions.textContent = `✓ ${done[0].toUpperCase()}${done.slice(1)}`; actions.classList.add('is-done'); }
  }
}

export function showImportReport(msgEl, added, reports, monday, dups) {
  const errors = reports.filter(r => r.level === 'error');
  const warns = reports.filter(r => r.level === 'warn');
  const infos = reports.filter(r => r.level === 'info');
  const summary = [
    `Imported ${added} task${added === 1 ? '' : 's'} for the week of ${formatYmd(monday || weekMondayForImport())}.`,
    errors.length ? `${errors.length} row${errors.length === 1 ? '' : 's'} skipped.` : '',
    dups && dups.length ? `${dups.length} possible duplicate${dups.length === 1 ? '' : 's'}.` : '',
    warns.length ? `${warns.length} best guess${warns.length === 1 ? '' : 'es'} to check.` : '',
    infos.length ? `${infos.length} filled in automatically.` : '',
  ].filter(Boolean).join(' ');
  if (msgEl) {
    msgEl.textContent = summary;
    msgEl.style.whiteSpace = 'normal';
    msgEl.classList.toggle('err', errors.length > 0);
  }
  const box = document.getElementById('week-plan-report');
  if (!box) return;
  const section = level => {
    const groups = groupReports(reports.filter(r => r.level === level));
    return reportSection(level, groups.reduce((n, g) => n + g.rows.length, 0), `<ul class="import-items">${groups.map(g => `
      <li class="import-item"><span class="import-item-text">${escapeHtml(g.kind)}
        <span class="import-names">${g.rows.map(r => escapeHtml(r.name || `row ${r.row}`)).join(' · ')}</span></span></li>`).join('')}</ul>`);
  };
  const body = section('error') + duplicatesHTML(dups) + section('warn') + section('info');
  box.innerHTML = body && `<div class="import-card">
    <button type="button" class="btn import-close" ${act('importReportClose')}>Close</button>
    ${body}</div>`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
