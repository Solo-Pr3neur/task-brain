/**
 * Encrypted sync: this device's plan ⇄ the one encrypted file ("box") on the server.
 * The rules, and why: docs/work/2026-12-31-encrypted-sync.md, "Rules for connecting the app".
 * What arrives is always merged, never put in place of the plan here, unless the user picks that.
 */
import { state } from './state.js';
import { deps } from './deps.js';
import { getPersistPayload } from './storage.js';
import { mergePayloads, samePlan, setDirty, TOMBSTONE_DAYS } from './merge.js';
import { showPayload, lsGet, lsDel, refreshSyncStatus } from './sync.js';
import { rememberBefore } from './copy.js';
import { upgradePayload } from './upgrade.js';
import { supported, newCode, readCode, keysFromCode, sealPlan, openPlan, markOf, compareMarks } from './box-crypto.js';

const LS_CODE = 'tb-box-code';
/** { rev, print, at }: the newest file this device has taken in or saved, and when it last synced. */
const LS_MARK = 'tb-box-mark';
const LS_WARNING = 'tb-box-warning';
/** Set while a new box still has to be made. Only then may a missing box be created. */
const LS_NEW = 'tb-box-new';
const SEND_AFTER = 3000;
const LOOK_EVERY = 5 * 60000;
const RETRY_AFTER = 60000;
const TIMEOUT = 20000;
/** Deletions are forgotten after TOMBSTONE_DAYS; a device away longer has to ask before it merges. */
const AWAY_DAYS = TOMBSTONE_DAYS - 5;

/**
 * One server per environment, so a real code can't reach a real box from staging or a preview.
 * An address that isn't listed has no encrypted sync, and the app doesn't show it.
 */
const SERVERS = {
  localhost: 'http://localhost:8787/box',
  // Staging (server/wrangler.staging.jsonc). Other Vercel previews have none.
  'task-brain-pi.vercel.app': 'https://shijin-box-staging.ganbare.workers.dev/box',
};
export function boxServer(host = typeof location !== 'undefined' ? location.hostname : '') {
  return Object.hasOwn(SERVERS, host) ? SERVERS[host] : '';
}

/**
 * phase: 'off' · 'ready' · 'busy' · 'waiting' (will try again) · and those that need the user:
 * 'gone' no box any more · 'damaged' it doesn't open · 'update' this app is too old · 'away' gone too long · 'full'
 */
/** `took`: the other plan took the place of what was here, so Undo can be offered. */
export const box = { phase: 'off', note: '', warning: '', took: false, onChange() {} };
function set(phase, note = '') {
  box.phase = phase;
  box.note = note;
  box.onChange();
  refreshSyncStatus();
}
const NEEDS_USER = ['gone', 'damaged', 'update', 'away', 'full'];

export const boxCode = () => lsGet(LS_CODE);
export const boxOn = () => !!(boxServer() && boxCode());
function mark() { try { return JSON.parse(lsGet(LS_MARK) || 'null'); } catch (e) { return null; } }
export const boxSyncedAt = () => mark()?.at || '';

/** A warning stays, also after a reload, until the user has seen it. */
function warn(text) {
  box.warning = text;
  try { localStorage.setItem(LS_WARNING, text); } catch (e) {}
}
export function boxLoadWarning() { box.warning = lsGet(LS_WARNING) || ''; }
export function boxSeen() {
  box.warning = '';
  lsDel(LS_WARNING);
  box.onChange();
  refreshSyncStatus();
}

/** Unlike lsSet this says when it fails: a code that isn't kept would be lost. */
function keep(k, v) {
  try { localStorage.setItem(k, v); } catch (e) { throw new Error('This browser does not let the app save here, so sync can not be switched on.'); }
}
/** The remembered number never goes down (another tab may be further). Losing the mark only weakens the old-copy check. */
function keepMark({ rev, print }) {
  const now = mark();
  const top = now?.rev > rev ? now : { rev, print };
  try { keep(LS_MARK, JSON.stringify({ rev: top.rev, print: top.print, at: new Date().toISOString() })); } catch (e) {}
  lsDel(LS_NEW);
}

let keysFor = { code: '', keys: null };
async function keys(code = boxCode()) {
  if (keysFor.code === code) return { ...keysFor.keys, code };
  const made = await keysFromCode(code);
  // Switched off meanwhile: don't keep the keys of a code that was just forgotten.
  if (code === boxCode()) keysFor = { code, keys: made };
  return { ...made, code };
}
/** Sync was switched off, or to another code, while we waited (here or in another tab): this round must not go on. */
function stillOurs(k) {
  if (k.code && k.code !== boxCode()) throw new Error('Sync was switched off meanwhile.');
}

/* ---------- the server ---------- */

class ServerError extends Error {
  constructor(status) { super(`Sync server answered ${status}`); this.status = status; }
}

async function call(k, method, version, body) {
  const res = await fetch(boxServer(), {
    method, body, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(TIMEOUT),
    headers: { Authorization: `Bearer ${k.accessToken}`, ...(version && { 'Box-Version': version }) },
  });
  stillOurs(k);
  return res;
}

/** → { version, file } or null when there is no box. */
async function getBox(k) {
  const res = await call(k, 'GET');
  if (res.status === 404) return null;
  const version = res.headers.get('Box-Version');
  // Without a version it isn't our server's answer (a login page of a hotel network, say).
  if (!res.ok || !version) throw new ServerError(res.status);
  return { version, file: new Uint8Array(await res.arrayBuffer()) };
}

/** Save as number `rev`. → true, or false when another device was first. */
async function putBox(k, version, rev, plan) {
  const file = await sealPlan(k.key, rev, plan);
  const res = await call(k, 'PUT', version, file);
  if (res.status === 409) return false;
  if (!res.ok || !res.headers.get('Box-Version')) throw new ServerError(res.status);
  const saved = await markOf(file, rev);
  stillOurs(k);
  keepMark(saved);
  return true;
}

/* ---------- one round of sync ---------- */

function takeIn(plan) {
  showPayload(plan);
  // GitHub sync, when it is on too, doesn't have this yet.
  setDirty(true);
  state.editGen = (state.editGen || 0) + 1;
  if (deps.ghConnected() && state.syncGate === 'ready') {
    clearTimeout(state.ghPushTimer);
    state.ghPushTimer = setTimeout(() => deps.ghPush({ quiet: true }), 1800);
  }
}

const awayTooLong = m => !!m?.at && Date.now() - Date.parse(m.at) > AWAY_DAYS * 86400000;
const OLD_COPY = 'The server had an older copy than this device. Nothing here was lost, and the newer plan was saved again.';

/** choice: 'combine' or 'take' answers 'away'; 'replace' answers 'damaged'. */
async function round(choice) {
  const k = await keys();
  for (let attempt = 0; attempt < 5; attempt++) {
    const m = mark();
    const got = await getBox(k);
    if (!got) {
      if (!lsGet(LS_NEW)) return set('gone');
      sentGen = state.editGen || 0;
      if (await putBox(k, 'new', 1, getPersistPayload())) return set('ready');
      continue;
    }
    let opened;
    try { opened = await openPlan(k.key, got.file); } catch (e) {
      stillOurs(k);
      if (e.code === 'newer-format') return set('update');
      // 'not-a-box' too: getBox only lets through what our server has stored.
      if (!['cannot-open', 'bad-contents', 'not-a-box'].includes(e.code)) throw e;
      if (choice !== 'replace') return set('damaged');
      sentGen = state.editGen || 0;
      if (await putBox(k, got.version, (m?.rev || 0) + 1, getPersistPayload())) return set('ready');
      continue;
    }
    stillOurs(k);
    const { rev } = opened;
    if (Number(opened.plan.version) > getPersistPayload().version) return set('update');
    // Before merging: a merge takes the newest version number, so an older plan would never be upgraded after it.
    const plan = upgradePayload(opened.plan);
    if (awayTooLong(m) && !choice) return set('away');

    const received = await markOf(got.file, rev);
    stillOurs(k);
    const verdict = compareMarks(m, received);
    const suspicious = verdict === 'old' || verdict === 'split';
    if (suspicious) warn(OLD_COPY);

    // No await from here to the snapshot for sending: an edit made meanwhile must not slip between them.
    if (choice === 'take') {
      box.took = state.tasks.length + (state.notes || []).length > 0;
      rememberBefore();
      takeIn(plan);
      // Done. If the save below fails, the next round must not take again: that would undo newer edits and the undo copy.
      if (pending === 'take') pending = using = 'combine';
    } else {
      const merged = mergePayloads(getPersistPayload(), plan);
      if (!samePlan(merged, getPersistPayload())) takeIn(merged);
    }
    choice = choice && 'combine';
    const mine = getPersistPayload();
    sentGen = state.editGen || 0;
    if (samePlan(mine, plan) && !suspicious) {
      keepMark(received);
      return set('ready');
    }
    // The number stays the highest one seen, also when an older copy came back.
    if (!suspicious) keepMark(received);
    if (await putBox(k, got.version, Math.max(m?.rev || 0, rev) + 1, mine)) return set('ready');
  }
  throw new ServerError(409);
}

/** Which edits (state.editGen) the last sent or compared plan had. */
let sentGen = 0;
/** The user's answer, kept until a round got through with it. */
let pending;
/** The answer the running round works with. */
let using;
let running = null;
let again = false;
let timer = null;
function later(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => { timer = null; boxSync(); }, ms);
  timer.unref?.(); // Node, in tests
}

/** Sync now. Calls during a run are answered by one more run after it. */
export function boxSync(choice) {
  if (!boxOn()) return Promise.resolve();
  if (choice) pending = choice;
  if (running) { again = true; return running.then(() => (choice && pending ? boxSync(pending) : undefined)); }
  // These wait for the user's answer. 'gone' and 'update' can also clear up by themselves.
  if (!choice && ['damaged', 'away', 'full'].includes(box.phase)) return Promise.resolve();
  clearTimeout(timer);
  timer = null;
  const code = boxCode();
  if (choice || !NEEDS_USER.includes(box.phase)) set('busy');
  using = pending;
  running = round(using).then(() => { if (pending === using) pending = undefined; }).catch(e => {
    if (boxCode() !== code) return;
    console.warn('Encrypted sync:', e.name, e.status || '');
    if (e.status === 413) return set('full');
    set('waiting', e.status === 429 ? 'The server is busy.' : 'The server can not be reached.');
  }).finally(() => {
    running = null;
    if (!boxOn()) { again = false; return; }
    if (box.phase === 'waiting') later(RETRY_AFTER);
    else if (!NEEDS_USER.includes(box.phase) && (again || (state.editGen || 0) !== sentGen)) later(SEND_AFTER);
    again = false;
  });
  return running;
}

/* ---------- what the user can do ---------- */

/** New code, new box, from the plan on this device. */
export async function boxStart() {
  const code = await newCode();
  await running;
  lsDel(LS_MARK);
  // Kept before the first save: if the answer gets lost, the next try finds the box by this code.
  keep(LS_NEW, '1');
  keep(LS_CODE, code);
  box.phase = 'ready';
  return boxSync();
}

/** Look behind a typed code. → { code, plan } for boxJoin. Throws an Error with a message for the user. */
export async function boxFind(typed) {
  const code = await readCode(typed);
  const k = await keysFromCode(code);
  let got;
  try { got = await getBox(k); } catch (e) { throw new Error('The server can not be reached. Try again in a moment.'); }
  if (!got) throw new Error('There is no plan for this code. Check that it is the newest code, and that the online copy was not deleted.');
  let opened;
  try { opened = await openPlan(k.key, got.file); } catch (e) {
    throw new Error(e.code === 'newer-format' ? 'This plan may need a newer version of the app. Reload the page and try again.' : 'The online copy is damaged and can not be opened.');
  }
  if (Number(opened.plan.version) > getPersistPayload().version) throw new Error('This plan was saved by a newer version of the app. Reload the page and try again.');
  return { code, plan: opened.plan };
}

/** how: 'take' the found plan (what was here is kept for Undo) or 'combine' both. */
export async function boxJoin(code, how) {
  await running;
  lsDel(LS_MARK);
  lsDel(LS_NEW);
  keep(LS_CODE, code);
  box.phase = 'ready';
  return boxSync(how);
}

/** This device stops; the online copy and other devices go on. */
export function boxStop() {
  clearTimeout(timer);
  timer = null;
  lsDel(LS_CODE);
  lsDel(LS_MARK);
  lsDel(LS_NEW);
  box.warning = '';
  lsDel(LS_WARNING);
  box.took = false;
  pending = undefined;
  keysFor = { code: '', keys: null };
  set('off');
}

/** After 'full': the user made the plan smaller. */
export function boxRetry() {
  box.phase = 'ready';
  return boxSync();
}

/** Delete the box. The code ends with it. Throws when the server didn't confirm. */
export async function boxDelete() {
  await running;
  // After the wait: the round that just ended may have planned another one.
  clearTimeout(timer);
  const res = await call(await keys(), 'DELETE');
  if (res.status !== 204) throw new ServerError(res.status);
  boxStop();
}

/** What the user has to see, whatever else the footer shows. */
export function boxNotice() {
  if (!boxOn()) return '';
  if (NEEDS_USER.includes(box.phase)) return 'Sync needs you: see Your data';
  return box.warning ? 'Sync notice: see Your data' : '';
}

export function boxStatus() {
  if (!boxOn()) return '';
  if (box.phase === 'busy' && !boxSyncedAt()) return 'Syncing…';
  if (box.phase === 'waiting') return 'Not synced yet';
  return boxNotice() || 'Synced';
}

/** Startup. Resolves when the first round is done, so nothing is seeded before the plan is here. */
export function bootBox() {
  if (!boxServer()) return Promise.resolve();
  if (!supported()) { box.phase = 'off'; box.onChange(); return Promise.resolve(); }
  deps.planChanged = () => { if (boxOn() && !NEEDS_USER.includes(box.phase)) { if (running) again = true; else later(SEND_AFTER); } };
  deps.boxStatus = boxStatus;
  deps.boxNotice = boxNotice;
  if (boxOn()) boxLoadWarning();
  document.addEventListener('visibilitychange', () => {
    // Coming back: look for changes. Leaving with something unsent: send it now, a phone may close the page.
    if (!document.hidden || timer) boxSync();
  });
  window.addEventListener('online', () => boxSync());
  setInterval(() => { if (!document.hidden) boxSync(); }, LOOK_EVERY);
  return boxSync();
}
