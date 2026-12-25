/**
 * Validating week-plan import (JSON preferred, CSV legacy).
 * Schema source of truth: schema/plan.schema.json
 */
import { defaultImportMonday, csvRowsToItems, IMPORT_FIELDS, parseCsvText } from './import-rows.js';
import { showImportReport } from './import-report.js';
import { validateAndBuildItems } from './import-validate.js';
import { parseYmd, mondayOnOrBefore, state, uid, formatYmd, esc } from './state.js';
import { ensureProjectsMigrated } from './projects.js';
import { deps } from './deps.js';
import { findSimilar } from './similar.js';
import { getPersistPayload } from './storage.js';
import { isoWeek, buildPrebrief, previousWeek } from '../scripts/lib/week.mjs';
export {
  DOMAINS, LENGTHS, SLOT_START, DAY_OFFSET, resolveDomainProject, ensureProjectRecord, defaultImportMonday,
  domainFromName, parseWho, IMPORT_FIELDS, csvRowsToItems, parseCsvText,
} from './import-rows.js';
export { validateAndBuildItems } from './import-validate.js';
export { importDuplicateAction, importReportClose } from './import-report.js';

/** The "Week of" picker next to Import week plan; falls back to defaultImportMonday(). */
export function weekMondayForImport() {
  const picked = parseYmd(document.getElementById('week-plan-week')?.value || '');
  return picked ? mondayOnOrBefore(picked) : defaultImportMonday();
}

/**
 * Review of the week before "Week of" as Markdown, for the weekly planning conversation:
 * done, slipped, still open, someday items due. Same text as `extract_week.mjs --prebrief-only`.
 */
export function exportWeekReview() {
  const label = isoWeek(weekMondayForImport());
  const md = buildPrebrief(getPersistPayload(), label);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
  a.download = `review-${previousWeek(label)}.md`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** Same task twice = same name, day, domain and note. Two "Dump" rows with different notes are both kept. */
function importKey(t) {
  return [t.name, t.date || '', t.domain || '', t.note || ''].join('|').toLowerCase();
}

export function commitImportedTasks(tasks, reports, monday) {
  ensureProjectsMigrated();
  // Open tasks before this import, plus the rows added before each one: candidates for "same work".
  const before = state.tasks.filter(t => !t.done);
  const existing = new Map(state.tasks.map(t => [importKey(t), t.id]));
  const ids = [];
  const sameAs = new Map();
  tasks.forEach(t => {
    const key = importKey(t);
    if (existing.has(key)) { sameAs.set(t.id, existing.get(key)); return; }
    existing.set(key, t.id);
    state.tasks.push(t);
    ids.push(t.id);
  });
  // A subtask whose parent row was already imported points at the task that is already there.
  tasks.forEach(t => { if (t.parentId && sameAs.has(t.parentId)) t.parentId = sameAs.get(t.parentId); });
  const addedSoFar = [];
  const dups = [];
  ids.forEach(id => {
    const t = state.tasks.find(x => x.id === id);
    const hit = findSimilar(t, [...before, ...addedSoFar]);
    if (hit) dups.push({ taskId: t.id, name: t.name, matchId: hit.match.id, matchName: hit.match.name, why: hit.why, inFile: addedSoFar.includes(hit.match) });
    addedSoFar.push(t);
  });
  const added = ids.length;
  if (added) {
    if (!Array.isArray(state.imports)) state.imports = [];
    state.imports.push({ id: uid(), from: tasks[0].imported.from, at: new Date().toISOString(), taskIds: ids });
  }
  deps.save();
  try { if (typeof deps.render === 'function') deps.render(); } catch (e) { console.warn('render after import', e); }
  try { if (typeof deps.renderDashboard === 'function') deps.renderDashboard(); } catch (e) { console.warn('dashboard after import', e); }
  showImportReport(document.getElementById('week-plan-msg'), added, reports, monday, dups);
  renderImportHealth();
  try { if (typeof deps.switchPhase === 'function') deps.switchPhase('plan'); } catch (e) { console.warn('switchPhase after import', e); }
  return added;
}

export function importWeeklyPlanRows(rows) {
  const items = csvRowsToItems(rows);
  const { tasks, rows: reports } = validateAndBuildItems(items);
  if (!tasks.length && !reports.length) {
    const msg = document.getElementById('week-plan-msg');
    if (msg) msg.textContent = 'No tasks found in file.';
    return;
  }
  commitImportedTasks(tasks, reports);
}

export function importWeeklyPlanJson(obj, source) {
  const msg = document.getElementById('week-plan-msg');
  if (!obj || typeof obj !== 'object') {
    if (msg) msg.textContent = 'JSON must be an object with items[].';
    return;
  }
  const items = Array.isArray(obj.items) ? obj.items.map((it, i) => ({ ...it, _row: i + 1 })) : null;
  if (!items) {
    if (msg) msg.textContent = 'JSON missing items array (see schema/plan.schema.json).';
    return;
  }
  if (obj.version != null && obj.version !== 1) {
    if (msg) msg.textContent = `Unsupported plan version ${obj.version} (need 1).`;
    return;
  }
  // weekOf in the file wins over the Year week selection, so a plan lands on the week it was made for.
  const monday = parseYmd(obj.weekOf) ? mondayOnOrBefore(parseYmd(obj.weekOf)) : undefined;
  const { tasks, rows: reports } = validateAndBuildItems(items, { monday, source });
  commitImportedTasks(tasks, reports, monday);
}

/**
 * Per import: how many tasks were corrected by hand or deleted since.
 * v2 is done when three weekly imports in a row show zero of both.
 */
export function importHealth() {
  const byId = new Map(state.tasks.map(t => [t.id, t]));
  return (state.imports || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).map(imp => {
    let fixed = 0, deleted = 0;
    const fields = {};
    const taskIds = Array.isArray(imp.taskIds) ? imp.taskIds : [];
    taskIds.forEach(id => {
      const t = byId.get(id);
      if (!t) { deleted++; return; }
      // Only fields recorded at import time count (older imports predate some fields).
      const diff = IMPORT_FIELDS.filter(f => t.imported && f in t.imported && (t[f] ?? null) !== (t.imported[f] ?? null));
      if (diff.length) fixed++;
      diff.forEach(f => { fields[f] = (fields[f] || 0) + 1; });
    });
    return { ...imp, taskIds, count: taskIds.length, fixed, deleted, fields };
  });
}

/** Fill the Week-of picker with the default week the first time Plan renders. */
export function renderImportWeekHint() {
  const input = document.getElementById('week-plan-week');
  if (input && !input.value) input.value = formatYmd(defaultImportMonday());
}

export function renderImportHealth() {
  renderImportWeekHint();
  const el = document.getElementById('import-health');
  if (!el) return;
  const rows = importHealth().slice(0, 6);
  el.innerHTML = rows.length
    ? `<div class="section-label">Import accuracy · goal: 3 weeks in a row with 0 fixes</div>
      <ul class="plan-batch-list">${rows.map(r => {
        const what = Object.entries(r.fields).map(([f, n]) => `${f} ×${n}`).join(', ');
        return `<li><strong>${esc(r.from)}</strong> · ${r.count} imported · ${r.fixed} corrected · ${r.deleted} deleted${what ? ` — ${esc(what)}` : ''}</li>`;
      }).join('')}</ul>`
    : '';
}

export function importWeeklyPlanFile(input) {
  const file = input && input.files && input.files[0];
  if (!file) return;
  const msg = document.getElementById('week-plan-msg');
  if (msg) { msg.textContent = 'Reading ' + file.name + '…'; msg.classList.remove('err'); }
  const name = file.name.toLowerCase();
  if (name.endsWith('.json')) {
    const reader = new FileReader();
    reader.onload = () => {
      try { importWeeklyPlanJson(JSON.parse(reader.result), file.name.replace(/\.json$/i, '')); }
      catch (e) { if (msg) msg.textContent = 'JSON parse failed.'; }
    };
    reader.readAsText(file);
  } else if (name.endsWith('.csv')) {
    const reader = new FileReader();
    reader.onload = () => {
      try { importWeeklyPlanRows(parseCsvText(reader.result)); }
      catch (e) {
        console.error(e);
        if (msg) msg.textContent = 'CSV import failed: ' + (e && e.message ? e.message : String(e));
      }
    };
    reader.readAsText(file);
  } else if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        if (typeof XLSX === 'undefined') throw new Error('SheetJS not loaded — check network/CDN');
        const wb = XLSX.read(reader.result, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        importWeeklyPlanRows(rows);
      } catch (e) {
        console.error(e);
        if (msg) msg.textContent = 'XLSX import failed: ' + (e && e.message ? e.message : String(e));
      }
    };
    reader.readAsArrayBuffer(file);
  } else if (msg) {
    msg.textContent = 'Use .json (preferred), .csv, or .xlsx.';
  }
  input.value = '';
}
