/** The import report under the Import button, with likely duplicates. */
import { renderImportHealth, weekMondayForImport } from './import-plan.js';
import { state, formatYmd } from './state.js';
import { deps } from './deps.js';
import { act } from './actions.js';

/** Warnings grouped by kind ("priority missing → 0 · 5 tasks"), each expandable to its rows. */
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

function duplicatesHTML(dups) {
  if (!dups || !dups.length) return '';
  const q = v => escapeHtml(JSON.stringify(String(v))).replace(/"/g, '&quot;');
  return `<div class="import-group dup"><div class="section-label">Possible duplicates — imported, check these</div>
    <ul class="import-report">${dups.map(d => `<li class="import-dup" id="dup-${escapeHtml(d.taskId)}">
      <span><strong>${escapeHtml(d.name)}</strong> ~ ${escapeHtml(d.matchName)}${d.inFile ? ' (also in this file)' : ''} · <em>${escapeHtml(d.why)}</em></span>
      <span class="import-dup-actions">
        <button type="button" class="btn" ${act('importDuplicateAction', d.taskId, d.matchId, 'keep')}>Keep both</button>
        <button type="button" class="btn" ${act('importDuplicateAction', d.taskId, d.matchId, 'sub')}>Make subtask</button>
        <button type="button" class="btn" ${act('importDuplicateAction', d.taskId, d.matchId, 'skip')}>Remove new</button>
      </span></li>`).join('')}</ul></div>`;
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
    if (actions) actions.textContent = `— ${done}`;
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
    warns.length ? `${warns.length} warning${warns.length === 1 ? '' : 's'}.` : '',
    infos.length ? `${infos.length} filled in automatically.` : '',
  ].filter(Boolean).join(' ');
  if (msgEl) {
    msgEl.textContent = summary;
    msgEl.style.whiteSpace = 'normal';
    msgEl.classList.toggle('err', errors.length > 0);
  }
  const box = document.getElementById('week-plan-report');
  if (!box) return;
  const section = (level, title) => {
    const groups = groupReports(reports.filter(r => r.level === level));
    if (!groups.length) return '';
    return `<div class="import-group ${level}"><div class="section-label">${title}</div>${groups.map(g => `
      <details ${level === 'error' ? 'open' : ''}><summary>${escapeHtml(g.kind)} · ${g.rows.length} task${g.rows.length === 1 ? '' : 's'}</summary>
        <ul class="import-report">${g.rows.map(r => `<li class="${level}">row ${r.row}${r.name ? ': ' + escapeHtml(r.name) : ''}</li>`).join('')}</ul>
      </details>`).join('')}</div>`;
  };
  box.innerHTML = section('error', 'Skipped rows') + duplicatesHTML(dups) + section('warn', 'Warnings — check these') + section('info', 'Filled in automatically');
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
