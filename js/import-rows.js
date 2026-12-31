/** Reading one imported cell or CSV row: domains, lengths, priority, who. */
import { state, mondayOnOrBefore, addDaysLocal, DEFAULT_DURATION } from './state.js';
import { addCustomDomain, allDomains, findDomain } from './domains.js';
import { domainKey } from './upgrade.js';
import { ensureProjectForDomain } from './projects.js';

export const LENGTHS = [15, 30, 60, 180];
export const SLOT_START = { morning: 9 * 60, afternoon: 13 * 60, evening: 18 * 60 };
export const DAY_OFFSET = { monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6 };

/** CSV Domain cell → { domain, project hint }; the name of an existing project counts too. */
export function resolveDomainProject(rawDomain) {
  const raw = String(rawDomain || '').trim();
  if (!raw) return { domain: null, project: null, warnings: ['missing domain'] };
  const hit = findDomain(raw);
  if (hit) return { ...hit, warnings: [] };
  const p = (state.projects || []).find(x => x.id !== 'unassigned' && domainKey(x.name) === domainKey(raw));
  if (p) return { domain: p.domain, project: p.name, warnings: [] };
  return { domain: null, project: null, unknown: raw, warnings: [] };
}

/** Domains a plan names that the list doesn't have yet are added to it. Returns the report rows. */
export function addDomainsFromItems(items) {
  const rows = [];
  items.forEach((item, i) => {
    if (!String(item.name || '').trim()) return;
    const { unknown } = resolveDomainProject(item.domain || item.projectDomain);
    if (!unknown || !addCustomDomain(unknown).ok) return;
    rows.push({ row: item._row ?? i + 1, level: 'info', message: `New domain added ("${unknown}")` });
  });
  return rows;
}

export function ensureProjectRecord(domain, projectLabel) {
  return ensureProjectForDomain(domain, projectLabel);
}

/** Monday of the week being planned: this week Mon–Thu, next week from Friday on (weekend planning). */
export function defaultImportMonday(now = new Date()) {
  const wd = (now.getDay() + 6) % 7;
  const mon = mondayOnOrBefore(now);
  return wd >= 4 ? addDaysLocal(mon, 7) : mon;
}

/** Everyday words: in a task name they rarely mean the domain ("work out", "dev meeting"). */
const TOO_COMMON = new Set(['personal', 'work', 'home', 'dev', 'other']);

/** Domain written in a task name ("Garden club: bus rental"), longest match first. */
export function domainFromName(name) {
  const words = s => ` ${String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const text = words(name);
  const names = [];
  allDomains().forEach(d => {
    [d.label, d.id].forEach(n => names.push({ words: words(n), domain: d.id, project: null }));
    (d.aliases || []).forEach(a => names.push({ words: words(a.name), domain: d.id, project: a.project || null }));
  });
  const hit = names.filter(n => n.words.trim() && !TOO_COMMON.has(n.words.trim()))
    .sort((a, b) => b.words.length - a.words.length).find(n => text.includes(n.words));
  return hit ? { domain: hit.domain, project: hit.project } : null;
}

export function snapLength(n) {
  const v = Math.round(Number(n));
  if (LENGTHS.includes(v)) return { value: v, warning: null };
  if (!Number.isFinite(v) || v <= 0) return { value: DEFAULT_DURATION, warning: `No length given — set to ${DEFAULT_DURATION} min` };
  // nearest allowed
  let best = LENGTHS[0];
  let bestD = Math.abs(v - best);
  for (const L of LENGTHS) {
    const d = Math.abs(v - L);
    if (d < bestD) { best = L; bestD = d; }
  }
  return { value: best, warning: `Length ${v} min is not an option — set to ${best} min` };
}

export function normalizePriority(raw) {
  if (raw === '' || raw == null) return { value: 0, warning: 'No priority given — set to 0' };
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return { value: 0, error: `Priority "${raw}" is not a number` };
  if (n < 0 || n > 3) return { value: Math.max(0, Math.min(3, n)), warning: `Priority ${n} is outside 0–3 — set to ${Math.max(0, Math.min(3, n))}` };
  return { value: n, warning: null };
}

export function normalizePressure(raw) {
  const p = String(raw || '').trim().toLowerCase();
  if (!p || /✕|✗|×/.test(p)) return { value: null, warning: null };
  if (p === 'urgent' || p === 'important') return { value: p, warning: null };
  return { value: null, error: `Time pressure "${raw}" is not urgent or important` };
}

/** Activity words people write in their plans that mean one of the four. */
export const ACTIVITY_ALIASES = { plan: 'research', planning: 'research' };

/** Fields compared against the imported copy: a difference means the import needed a hand fix. */
export const SIZE_WORDS = { simple: 'simple', small: 'simple', mid: 'mid', middle: 'mid', medium: 'mid', complex: 'complex', large: 'complex' };
export const LNO_WORDS = { l: 'L', leverage: 'L', n: 'N', neutral: 'N', o: 'O', overhead: 'O', optional: 'O' };
export const HHMM_RE = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/;

/** Who does it: empty/me → me, assistant/claude → Claude, local/ollama → local model, anything else → that person. */
export function parseWho(raw) {
  const v = String(raw || '').trim();
  const k = v.toLowerCase();
  if (!k || k === 'me') return { assignee: 'me' };
  if (['assistant', 'ai', 'agent', 'claude'].includes(k)) return { assignee: 'ai', agentWorker: 'claude' };
  if (['local', 'ollama'].includes(k)) return { assignee: 'ai', agentWorker: 'ollama' };
  return { assignee: 'person', delegateTo: v };
}

export const IMPORT_FIELDS = ['name', 'domain', 'projectId', 'activity', 'duration', 'lno', 'assignee'];

export function csvRowsToItems(rows) {
  if (!rows || !rows.length) return [];
  const header = rows[0].map(h => String(h || '').trim().toLowerCase());
  const idx = (names) => {
    for (const n of names) {
      const i = header.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const col = {
    key: idx(['key word', 'keyword', 'task', 'title', 'name']),
    domain: idx(['domain']),
    project: idx(['project', 'project name', 'project title']),
    priority: idx(['priority']),
    pressure: idx(['timepressure', 'time pressure']),
    slot: idx(['allotted time', 'slot', 'time of day']),
    day: idx(['allotted day', 'day', 'weekday']),
    length: idx(['length', 'duration', 'minutes']),
    sessions: idx(['sessions']),
    start: idx(['start', 'start time', 'at']),
    size: idx(['size']),
    activity: idx(['activity']),
    lno: idx(['lno']),
    who: idx(['who', 'who does it', 'assignee']),
    parent: idx(['parent', 'parent task']),
    desc: idx(['description', 'notes', 'details']),
  };
  // Legacy CSVs sometimes label the domain column "project"
  if (col.domain < 0 && col.project >= 0) {
    col.domain = col.project;
    col.project = -1;
  }
  const items = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const name = String(row[col.key] || '').trim();
    if (!name) continue;
    items.push({
      _row: r + 1,
      name,
      domain: col.domain >= 0 ? row[col.domain] : '',
      project: col.project >= 0 ? row[col.project] : '',
      priority: col.priority >= 0 ? row[col.priority] : '',
      timepressure: col.pressure >= 0 ? row[col.pressure] : '',
      slot: col.slot >= 0 ? row[col.slot] : '',
      weekday: col.day >= 0 ? row[col.day] : '',
      length: col.length >= 0 ? row[col.length] : '',
      sessions: col.sessions >= 0 ? row[col.sessions] : 1,
      start: col.start >= 0 ? row[col.start] : '',
      size: col.size >= 0 ? row[col.size] : '',
      activity: col.activity >= 0 ? row[col.activity] : '',
      lno: col.lno >= 0 ? row[col.lno] : '',
      who: col.who >= 0 ? row[col.who] : '',
      parent: col.parent >= 0 ? row[col.parent] : '',
      description: col.desc >= 0 ? row[col.desc] : '',
    });
  }
  return items;
}

export function parseCsvText(text) {
  const rows = [];
  let row = [], cell = '', i = 0, q = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  while (i < s.length) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i += 2; continue; }
        q = false; i++; continue;
      }
      cell += ch; i++; continue;
    }
    if (ch === '"') { q = true; i++; continue; }
    if (ch === ',') { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    if (ch === '\r') { i++; continue; }
    cell += ch; i++;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
