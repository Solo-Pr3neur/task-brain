/**
 * The Shijin ↔ Dojo contract: two files in the private data repo, one writer each.
 *   dojo/orders.json    written by Shijin (here): only `train` responses, never anything else from Develop
 *   dojo/progress.json  written by Dojo; Shijin only reads it
 * Schemas: schema/dojo-orders.schema.json, schema/dojo-progress.schema.json.
 */
import { state } from './state.js';
import { ghCfg, ghApi, ghReadJson, b64enc, isPublicAppRepo } from './sync.js';

export const ORDERS_PATH = 'dojo/orders.json';
export const PROGRESS_PATH = 'dojo/progress.json';
const LS_PROGRESS = 'tb-dojo-progress';
const LS_EXPORTED = 'tb-dojo-orders-exported';

/**
 * dojo/orders.json from the state, without exportedAt (added on write) so two builds of the same
 * state compare equal. Pure apart from reading `st`.
 */
export function buildOrders(st) {
  const hyps = new Map((st.developHypotheses || []).map(h => [h.id, h]));
  const settings = st.developSettings || { weeklyMinutes: 0, split: {} };
  const orders = (st.developResponses || [])
    .filter(r => r.type === 'train' && r.status === 'open')
    .sort((a, b) => String(a.openedAt).localeCompare(String(b.openedAt)))
    .map(r => {
      const h = hyps.get(r.hypothesisId);
      return {
        id: r.id,
        hypothesis: h ? h.text : '',
        lensNote: h ? h.lensNote || '' : '',
        gap: r.text || '',
        track: r.track,
        weeklyMinutes: r.weeklyMinutes,
        sessions: r.sessions,
        success: { text: (r.success && r.success.text) || '' },
        openedAt: r.openedAt,
        blocks: (st.tasks || []).filter(t => t.developResponseId === r.id && t.date)
          .sort((a, b) => a.date.localeCompare(b.date))
          .map(t => ({ taskId: t.id, date: t.date, start: t.start || null, duration: Number(t.duration) || 0, done: !!t.done })),
      };
    });
  return {
    version: 1,
    budget: { weeklyMinutes: settings.weeklyMinutes, split: { ...settings.split } },
    orders,
  };
}

let exporting = null;
/**
 * Write dojo/orders.json when it differs from the last copy this device wrote. Runs after a
 * successful data.json save. Quiet: a failure is retried after the next save.
 */
export function exportDojoOrders() {
  const c = ghCfg();
  if (!c.token || !c.owner || !c.repo || isPublicAppRepo(c.owner, c.repo) || exporting) return Promise.resolve(false);
  const body = buildOrders(state);
  const key = `${c.owner}/${c.repo}`;
  const json = JSON.stringify(body);
  let last = {};
  try { last = JSON.parse(localStorage.getItem(LS_EXPORTED) || '{}'); } catch (e) { last = {}; }
  // Nothing to say yet and nothing written before: leave the repo alone.
  if (last[key] === json || (!body.orders.length && !last[key])) return Promise.resolve(false);
  const put = sha => ghApi(c, 'PUT', {
    message: 'Shijin: Dojo training orders',
    content: b64enc(JSON.stringify({ ...body, exportedAt: new Date().toISOString() }, null, 2) + '\n'),
    ...(sha ? { sha } : {}),
  }, null, ORDERS_PATH);
  const currentSha = () => ghApi(c, 'GET', null, null, ORDERS_PATH)
    .then(r => (r.status === 404 ? null : r.ok ? r.json().then(j => j.sha) : Promise.reject(r.status)));
  exporting = currentSha()
    .then(sha => put(sha))
    // Another device wrote in between: take its sha and write once more (same state → same orders).
    .then(r => ((r.status === 409 || r.status === 422) ? currentSha().then(put) : r))
    .then(r => {
      if (!r.ok) throw r.status;
      last[key] = json;
      try { localStorage.setItem(LS_EXPORTED, JSON.stringify(last)); } catch (e) {}
      return true;
    })
    .catch(e => { console.warn('dojo orders', e); return false; })
    .finally(() => { exporting = null; });
  return exporting;
}

export function loadCachedDojoProgress() {
  try { state.dojoProgress = JSON.parse(localStorage.getItem(LS_PROGRESS) || 'null'); } catch (e) { state.dojoProgress = null; }
}

/** dojo/progress.json, or null while Dojo has not written one. */
export function normalizeProgress(j) {
  if (!j || typeof j !== 'object' || !j.orders || typeof j.orders !== 'object') return null;
  const orders = {};
  Object.entries(j.orders).forEach(([id, o]) => {
    if (!o || typeof o !== 'object') return;
    orders[id] = {
      sessions: (Array.isArray(o.sessions) ? o.sessions : []).filter(x => x && typeof x === 'object').map(x => ({
        date: String(x.date || ''), minutes: Math.max(0, Number(x.minutes) || 0),
        ...(x.taskId ? { taskId: String(x.taskId) } : {}), ...(x.note ? { note: String(x.note) } : {}),
      })),
      ...(o.status === 'practising' || o.status === 'done' ? { status: o.status } : {}),
    };
  });
  return { version: 1, updatedAt: String(j.updatedAt || ''), orders };
}

let lastFetch = 0;
/** Read dojo/progress.json (throttled to once a minute unless forced). Keeps the cached copy on failure. */
export function refreshDojoProgress(force) {
  if (!force && Date.now() - lastFetch < 60000) return Promise.resolve(state.dojoProgress);
  lastFetch = Date.now();
  return ghReadJson(PROGRESS_PATH).then(j => {
    state.dojoProgress = normalizeProgress(j);
    try { localStorage.setItem(LS_PROGRESS, JSON.stringify(state.dojoProgress)); } catch (e) {}
    return state.dojoProgress;
  }).catch(e => { console.warn('dojo progress', e); return state.dojoProgress; });
}

/** Once Dojo keeps progress, spaced review is Dojo's job: Shijin stops adding reviews for its orders. */
export function dojoOwnsReviews(t) {
  return !!(t && t.developResponseId && state.dojoProgress);
}
