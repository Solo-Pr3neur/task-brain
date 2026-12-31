/**
 * Save a copy / Load a copy: the whole plan as one file, without a server or an account.
 * A copy can be put together with what is on this device, or take its place. Either way the state from
 * just before is kept, so a wrong click can be undone.
 */
import { state, esc, dayLabel, formatYmd } from './state.js';
import { deps } from './deps.js';
import { act } from './actions.js';
import { upgradePayload } from './upgrade.js';
import { getPersistPayload, applyPersistPayload } from './storage.js';
import { mergePayloads, markClean, pruneTombstones, setDirty } from './merge.js';

const LS_BEFORE = 'tb-before-load';
const MAX_BYTES = 20 * 1024 * 1024;
const clone = v => JSON.parse(JSON.stringify(v));
const count = p => (Array.isArray(p.tasks) ? p.tasks.length : 0);
const tasksText = n => `${n} ${n === 1 ? 'task' : 'tasks'}`;

/** Text of a chosen file → the plan in it. Throws an Error with a message for the user. */
export function readCopy(text) {
  let p = null;
  try { p = JSON.parse(text); } catch (e) { throw new Error('This file is not a Shijin copy (it could not be read).'); }
  if (!p || typeof p !== 'object' || !Array.isArray(p.tasks) || !Number.isFinite(p.version)) {
    throw new Error('This file is not a Shijin copy.');
  }
  if (p.version > getPersistPayload().version) throw new Error('This copy was made by a newer Shijin. Reload the page to update, then try again.');
  return upgradePayload(p);
}

/** Newest version of each task wins, nothing is lost; the same rules as sync. */
export function combineCopy(copy) {
  applyPersistPayload(mergePayloads(getPersistPayload(), copy));
  setDirty(true);
  deps.save();
}

/**
 * The copy takes the place of what is here. Every difference counts as an edit made now, so a synced
 * device follows instead of bringing the old state back.
 */
export function replaceWithCopy(copy) {
  const before = clone(getPersistPayload());
  applyPersistPayload(clone(copy));
  state.tombstones = pruneTombstones([...(before.tombstones || []), ...(state.tombstones || [])]);
  markClean(before);
  deps.save();
}

export function rememberBefore() {
  try { localStorage.setItem(LS_BEFORE, JSON.stringify(getPersistPayload())); return true; } catch (e) { return false; }
}

/* ---------- the panel ---------- */

let pending = null;
const box = () => document.getElementById('copy-box');
function say(text, buttons = '') {
  if (box()) box().innerHTML = `<p>${esc(text)}</p>${buttons ? `<div class="sync-actions">${buttons}</div>` : ''}`;
}
const btn = (label, action, main) => `<button type="button" class="btn ${main ? 'primary' : ''}" ${act(action)}>${esc(label)}</button>`;

export function copySave() {
  const p = getPersistPayload();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }));
  a.download = `shijin-copy-${formatYmd(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  say(`Saved ${tasksText(count(p))} to your downloads. Anyone with the file can read it, so keep it somewhere private.`);
}

export function copyPick() { document.getElementById('copy-file')?.click(); }

export async function copyChosen(input) {
  const file = input && input.files && input.files[0];
  if (!file) return;
  pending = null;
  try {
    if (file.size > MAX_BYTES) throw new Error('This file is too big to be a Shijin copy.');
    pending = readCopy(await file.text());
    const made = /^\d{4}-\d{2}-\d{2}/.test(pending.updatedAt || '') ? ` from ${dayLabel(formatYmd(new Date(pending.updatedAt)))}` : '';
    say(`The copy${made} has ${tasksText(count(pending))}. This device has ${tasksText(state.tasks.length)}. Combine keeps everything, and the newest version of each task. Replace makes this device, and any device synced with it, the same as the copy.`,
      btn('Combine', 'copyCombine', true) + btn('Replace', 'copyReplace') + btn('Cancel', 'copyCancel'));
  } catch (e) { say(e.message); }
  input.value = '';
}

function finish(apply, text) {
  if (!pending) return;
  const undo = rememberBefore();
  apply(pending);
  pending = null;
  redraw();
  say(`${text} This device now has ${tasksText(state.tasks.length)}.`, undo ? btn('Undo', 'copyUndo') : '');
}
export function copyCombine() { finish(combineCopy, 'Combined.'); }
export function copyReplace() { finish(replaceWithCopy, 'Replaced.'); }
export function copyCancel() { pending = null; if (box()) box().innerHTML = ''; }

export function copyUndo() {
  let before = null;
  try { before = JSON.parse(localStorage.getItem(LS_BEFORE) || 'null'); } catch (e) { /* handled below */ }
  if (!before) { say('There is nothing to go back to.'); return; }
  replaceWithCopy(before);
  try { localStorage.removeItem(LS_BEFORE); } catch (e) { /* private window */ }
  redraw();
  say(`Undone. This device has ${tasksText(state.tasks.length)} again.`);
}

function redraw() {
  deps.render();
  deps.renderDashboard();
  deps.renderYear();
  deps.renderDevelop();
}
