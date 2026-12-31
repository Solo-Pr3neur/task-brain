/**
 * Data version 20: domains are the user's own list (`customDomains`), no longer names in the code.
 * Pure: takes a payload, returns an upgraded copy (or the same object when there is nothing to do).
 * Runs on every payload that comes in: this device's, the synced one, and a loaded copy.
 */

/** Built into the app before version 20. Only for reading older data; delete once no older data is around. */
const BEFORE_V20 = [
  { id: 'ALFA', label: 'ALFA', color: '#E24B4A' },
  { id: 'SwingSociety', label: 'Swing Society', color: '#D4537E', aliases: [{ name: 'Swing Buzz', project: 'Swing Buzz' }] },
  { id: 'SwingShuffle', label: 'Swing & Shuffle', color: '#378ADD' },
  { id: 'Dorst', label: 'Dorst', color: '#EF9F27' },
  { id: 'Dev', label: 'Dev', color: '#8E5BD8', aliases: [{ name: 'Software Dev' }] },
  { id: 'Personal', label: 'Personal', color: '#1D9E75' },
];
/** Projects the app made by itself, with the domain each came with. */
const PROJECTS_BEFORE_V20 = { 'swing-shuffle': 'SwingShuffle', alfa: 'ALFA', dorst: 'Dorst' };

export const DATA_VERSION = 20;

/** What a new user starts with. */
export function defaultDomains() {
  return [
    { id: 'Work', label: 'Work', color: '#378ADD' },
    { id: 'Personal', label: 'Personal', color: '#1D9E75' },
  ];
}

export const domainKey = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function upgradePayload(d) {
  if (!d || typeof d !== 'object' || Number(d.version) >= 20) return d;
  const list = v => (Array.isArray(v) ? v : []);
  const used = new Set();
  const byKey = new Map();
  BEFORE_V20.forEach(x => [x.id, x.label, ...(x.aliases || []).map(a => a.name)].forEach(n => byKey.set(domainKey(n), x.id)));
  const use = raw => { const id = byKey.get(domainKey(raw)); if (id) used.add(id); };

  const usedProjects = new Set();
  [...list(d.tasks), ...list(d.notes)].forEach(t => {
    if (!t) return;
    use(t.domain);
    usedProjects.add(t.projectId || t.project);
  });
  list(d.developHypotheses).forEach(h => { if (h && h.area) { use(h.area.domain); usedProjects.add(h.area.projectId); } });
  list(d.yearRhythm && d.yearRhythm.dayBlocks).concat(list(d.dayBlocks)).forEach(b => { if (b) { use(b.domain); usedProjects.add(b.projectId); } });
  Object.keys(d.domainColors || {}).forEach(use);
  [...list(d.projects), ...list(d.customProjects)].forEach(p => {
    if (!p || (PROJECTS_BEFORE_V20[p.id] && !usedProjects.has(p.id))) return;
    (list(p.domains).length ? p.domains : [p.domain]).forEach(use);
  });

  const own = list(d.customDomains);
  const kept = BEFORE_V20.filter(x => used.has(x.id) && x.id !== 'Personal');
  const personal = BEFORE_V20.find(x => x.id === 'Personal');
  const domains = kept.length || own.length
    ? [...kept, personal, ...own]
    : defaultDomains();
  const ids = new Set();
  const customDomains = domains.filter(x => x && !ids.has(x.id) && ids.add(x.id)).map(x => ({ ...x }));

  // The app's own starting projects go when nothing uses them; the others become normal projects.
  const drop = p => p && PROJECTS_BEFORE_V20[p.id] && !usedProjects.has(p.id) && !ids.has(PROJECTS_BEFORE_V20[p.id]);
  const projects = list(d.projects).filter(p => !drop(p));
  const mirrored = new Set(list(d.customProjects).map(p => p && p.id));
  const customProjects = [
    ...projects.filter(p => p && PROJECTS_BEFORE_V20[p.id] && !mirrored.has(p.id))
      .map(p => ({ id: p.id, label: p.name, domain: p.domain, domains: p.domains, color: p.color })),
    ...list(d.customProjects).filter(p => !drop(p)),
  ];
  return { ...d, version: 20, customDomains, projects, customProjects };
}
