/** Domains: the areas a plan is divided into. The list is the user's own (state.customDomains). */

import { state, uid } from './state.js';
import { domainKey } from './upgrade.js';

/** Work without a domain lands here, so this one always exists (it can be renamed). */
const FALLBACK = { id: 'Personal', label: 'Personal', color: '#1D9E75' };
const PALETTE = ['#7F77DD', '#2A9D8F', '#C17A3A', '#9B59B6', '#16A085', '#E76F51', '#8D99AE', '#B5838D'];

/** Other names a domain goes by in an imported plan; `project` when the name means a project in it. */
function normalizeAliases(list) {
  return (Array.isArray(list) ? list : [])
    .map(a => (typeof a === 'string' ? { name: a } : a))
    .filter(a => a && String(a.name || '').trim())
    .map(a => ({ name: String(a.name).trim(), ...(a.project ? { project: String(a.project) } : {}) }));
}

export function normalizeCustomDomains(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  list.forEach(d => {
    if (!d || typeof d !== 'object') return;
    const label = String(d.label || d.name || '').trim();
    if (!label) return;
    const id = String(d.id || '').trim() || slug(label);
    if (seen.has(id)) return;
    seen.add(id);
    const aliases = normalizeAliases(d.aliases);
    out.push({
      id, label,
      ...(/^#[0-9a-f]{6}$/i.test(String(d.color || '')) ? { color: d.color } : {}),
      ...(aliases.length ? { aliases } : {}),
      ...(d.updatedAt ? { updatedAt: d.updatedAt } : {}),
    });
  });
  return out;
}

/** Latin names get a readable id; others (Кирилица) a random one. */
function slug(label) {
  return label.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `d-${uid()}`;
}

export function allDomains() {
  if (!Array.isArray(state.customDomains)) state.customDomains = [];
  return state.customDomains.some(d => d.id === FALLBACK.id) ? state.customDomains : state.customDomains.concat(FALLBACK);
}

/** A name from a plan → { domain, project } by id, label or alias, whatever its spaces and capitals. Null if unknown. */
export function findDomain(raw) {
  const s = String(raw || '').trim();
  const key = domainKey(s);
  if (!key) return null;
  const all = allDomains();
  const hit = all.find(d => d.id === s) || all.find(d => domainKey(d.label) === key) || all.find(d => domainKey(d.id) === key);
  if (hit) return { domain: hit.id, project: null };
  for (const d of all) {
    const a = (d.aliases || []).find(x => domainKey(x.name) === key);
    if (a) return { domain: d.id, project: a.project || null };
  }
  return key === 'other' ? { domain: FALLBACK.id, project: null } : null;
}

export function normalizeDomainId(raw) {
  const hit = findDomain(raw);
  return hit ? hit.domain : null;
}

/**
 * A record that names a domain the list doesn't have (another device, an old file) brings it back.
 * Without this the task would be moved to Personal and its domain lost.
 */
export function restoreMissingDomains() {
  const check = raw => {
    const id = String(raw || '').trim();
    if (!id || findDomain(id)) return;
    state.customDomains.push({ id, label: id.replace(/([a-z])([A-Z])/g, '$1 $2') });
  };
  if (!Array.isArray(state.customDomains)) state.customDomains = [];
  (state.tasks || []).forEach(t => check(t.domain));
  (state.projects || []).forEach(p => (Array.isArray(p.domains) && p.domains.length ? p.domains : [p.domain]).forEach(check));
}

export function domainLabel(id) {
  const d = allDomains().find(x => x.id === id);
  return d ? d.label : id || 'Personal';
}

export function normalizeDomainsList(raw) {
  if (Array.isArray(raw)) {
    const out = [];
    raw.forEach(x => {
      const id = normalizeDomainId(x);
      if (id && !out.includes(id)) out.push(id);
    });
    return out.length ? out : ['Personal'];
  }
  const one = normalizeDomainId(raw);
  return one ? [one] : ['Personal'];
}

export function primaryDomain(projectOrTask) {
  if (!projectOrTask) return 'Personal';
  if (Array.isArray(projectOrTask.domains) && projectOrTask.domains.length) {
    return normalizeDomainId(projectOrTask.domains[0]) || 'Personal';
  }
  return normalizeDomainId(projectOrTask.domain) || 'Personal';
}

const taken = (name, exceptId = null) => allDomains().some(d => d.id !== exceptId && domainKey(d.label) === domainKey(name));

export function addCustomDomain(label) {
  const name = String(label || '').trim();
  if (!name) return { ok: false, error: 'Name required' };
  if (taken(name)) return { ok: false, error: 'Domain already exists' };
  if (!Array.isArray(state.customDomains)) state.customDomains = [];
  const base = slug(name);
  let id = base;
  for (let n = 2; allDomains().some(d => d.id === id); n++) id = `${base}-${n}`;
  state.customDomains.push({ id, label: name });
  return { ok: true, id };
}

/** Only the name changes; tasks point at the id. The old name still works in an imported plan. */
export function renameDomain(id, label) {
  const name = String(label || '').trim();
  if (!name || taken(name, id)) return false;
  let d = state.customDomains.find(x => x.id === id);
  if (!d && id === FALLBACK.id) { d = { ...FALLBACK }; state.customDomains.push(d); }
  if (!d || d.label === name) return false;
  const aliases = normalizeAliases(d.aliases);
  if (domainKey(d.label) !== domainKey(name) && !aliases.some(a => domainKey(a.name) === domainKey(d.label))) aliases.push({ name: d.label });
  d.label = name;
  if (aliases.length) d.aliases = aliases;
  return true;
}

/** Everything in one domain moves to another; the name that goes away stays as an alias. */
export function mergeDomain(fromId, intoId) {
  const from = state.customDomains.find(d => d.id === fromId);
  if (!from || fromId === intoId || fromId === FALLBACK.id) return false;
  let into = state.customDomains.find(d => d.id === intoId);
  if (!into && intoId === FALLBACK.id) { into = { ...FALLBACK }; state.customDomains.push(into); }
  if (!into) return false;
  const move = x => { if (x && x.domain === fromId) x.domain = intoId; };
  [...(state.tasks || []), ...((state.yearRhythm && state.yearRhythm.dayBlocks) || [])].forEach(move);
  (state.developHypotheses || []).forEach(h => move(h && h.area));
  [...(state.projects || []), ...(state.customProjects || [])].forEach(p => {
    move(p);
    if (Array.isArray(p.domains)) p.domains = [...new Set(p.domains.map(d => (d === fromId ? intoId : d)))];
  });
  const known = new Set([into.label, ...normalizeAliases(into.aliases).map(a => a.name)].map(domainKey));
  const extra = normalizeAliases([from.label, ...(from.aliases || [])]).filter(a => !known.has(domainKey(a.name)) && known.add(domainKey(a.name)));
  if (extra.length) into.aliases = [...normalizeAliases(into.aliases), ...extra];
  state.customDomains = state.customDomains.filter(d => d.id !== fromId);
  if (state.domainColors) delete state.domainColors[fromId];
  if (Array.isArray(state.collapsedDomains)) state.collapsedDomains = state.collapsedDomains.filter(id => id !== fromId);
  return true;
}

/**
 * Two devices can each add a domain with one name under different ids (an import on one that wasn't synced yet).
 * Which id stays depends only on the ids, so every device picks the same one.
 */
export function mergeSameNameDomains() {
  const rank = d => (d.id === FALLBACK.id ? '' : d.id);
  const keep = new Map();
  allDomains().slice().sort((a, b) => (rank(a) < rank(b) ? -1 : 1)).forEach(d => {
    const key = domainKey(d.label);
    if (!key) return;
    if (keep.has(key)) mergeDomain(d.id, keep.get(key));
    else keep.set(key, d.id);
  });
}

export function isDomainCollapsed(domainId) {
  if (!Array.isArray(state.collapsedDomains)) {
    // Default: collapse domains with no tasks
    return null;
  }
  return state.collapsedDomains.includes(domainId);
}

export function toggleDomainCollapsed(domainId) {
  if (!Array.isArray(state.collapsedDomains)) state.collapsedDomains = [];
  const i = state.collapsedDomains.indexOf(domainId);
  if (i >= 0) state.collapsedDomains.splice(i, 1);
  else state.collapsedDomains.push(domainId);
}

export function setAllDomainsCollapsed(collapsed) {
  if (collapsed) {
    state.collapsedDomains = allDomains().map(d => d.id);
  } else {
    state.collapsedDomains = [];
  }
}

export function domainColor(domainId) {
  const id = normalizeDomainId(domainId) || domainId;
  const custom = state.domainColors && state.domainColors[id];
  if (custom) return custom;
  const all = allDomains();
  const i = all.findIndex(d => d.id === id);
  if (i < 0) return '#8D99AE';
  // Domains without a color of their own take the palette in order.
  return all[i].color || PALETTE[all.slice(0, i).filter(d => !d.color).length % PALETTE.length];
}

export function setDomainColor(domainId, color) {
  if (!/^#[0-9a-f]{6}$/i.test(String(color || ''))) return;
  if (!state.domainColors || typeof state.domainColors !== 'object') state.domainColors = {};
  state.domainColors[domainId] = color;
}

export function normalizeDomainColors(raw) {
  const out = {};
  if (raw && typeof raw === 'object') {
    Object.entries(raw).forEach(([k, v]) => { if (/^#[0-9a-f]{6}$/i.test(String(v))) out[k] = v; });
  }
  return out;
}

/** style="--dc:…" fragment for anything tinted by its domain. */
/** A small dot in the domain's color, placed before a task name. Empty without a domain. */
export function domainDotHTML(domainId) {
  return domainId ? `<span class="dom-dot" style="--dc:${domainColor(domainId)}" aria-hidden="true"></span>` : '';
}

export function domainStyleVar(domainId) {
  return domainId ? `--dc:${domainColor(domainId)};` : '';
}
