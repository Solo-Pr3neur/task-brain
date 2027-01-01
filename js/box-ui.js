/** "Your plan on other devices": the part of the data panel for encrypted sync (js/box-sync.js). */
import { state, esc } from './state.js';
import { act } from './actions.js';
import { copyUndo } from './copy.js';
import { supported } from './box-crypto.js';
import {
  box, boxServer, boxOn, boxCode, boxSyncedAt, boxSync, boxStart, boxFind, boxJoin, boxStop, boxRetry, boxDelete,
} from './box-sync.js';
import { deps } from './deps.js';

export { boxSeen } from './box-sync.js';

/** What is open: '' · 'enter' typing a code · 'found' choosing what to do with it · 'stop' · 'delete' */
let view = '';
let showCode = false;
let working = false;
let message = '';
let found = null;

const root = () => document.getElementById('box-panel');
const btn = (label, action, main) => `<button type="button" class="btn ${main ? 'primary' : ''}" ${act(action)}${working ? ' aria-disabled="true"' : ''}>${esc(label)}</button>`;
const p = text => `<p class="sync-hint">${text}</p>`;
const row = (...buttons) => `<div class="sync-actions">${buttons.join('')}</div>`;
const tasks = n => `${n} ${n === 1 ? 'task' : 'tasks'}`;
const hasPlan = () => state.tasks.length + (state.notes || []).length > 0;

const PRIVACY = p('Your plan is encrypted on this device before it is sent, so we can\'t read it. The server sees its size, when it changes, and your internet address. <a href="privacy.html">More about privacy</a>');

function offHtml() {
  if (view === 'enter') {
    return `<form class="box-form" data-submit="boxLookUp" data-submit-args='["$event"]'>
      <label for="box-code-in">Code from your other device</label>
      <input type="text" id="box-code-in" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="box-code-help box-msg" />
      <p class="sync-hint" id="box-code-help">There, open Your data and choose Show code. Capitals and dashes don't matter.</p>
      <div class="sync-actions"><button type="submit" class="btn primary"${working ? ' aria-disabled="true"' : ''}>Continue</button>${btn('Cancel', 'boxBack')}</div>
    </form>`;
  }
  if (view === 'found') {
    return p(`The plan for this code has ${tasks(found.count)}. This device already has ${tasks(state.tasks.length)}. Combine keeps everything from both. Or use only the other plan here; you can undo that.`)
      + row(btn('Combine', 'boxCombine', true), btn('Use the other plan', 'boxTake'), btn('Cancel', 'boxBack'));
  }
  return p('Keep the same plan on your phone, computer and tablet. No account: a code connects them.') + PRIVACY
    + row(btn('Start on this device', 'boxTurnOn', true), btn('I have a code', 'boxEnter'));
}

function codeHtml() {
  return `<p class="box-code" id="box-code" translate="no">${esc(boxCode())}</p>`
    + p('On your other device, open the app, choose Your data, then I have a code. <strong>Keep the code somewhere safe too:</strong> if you lose all your devices and the code, nobody can bring the plan back. Anyone with the code can read and change your plan.')
    + row(btn('Copy code', 'boxCopy', true), btn('Hide code', 'boxToggleCode'));
}

const NEEDS = {
  gone: () => p('<strong>The online copy is gone.</strong> It was deleted from another device, or not used for a year. Your plan is still here.')
    + row(btn('Start again with a new code', 'boxTurnOn', true), btn('Stop syncing here', 'boxStopNow')),
  damaged: () => p('<strong>The online copy can\'t be opened.</strong> Your plan is still here. You can put it in place of the damaged copy; changes that only another device had sent would be lost.')
    + row(btn('Replace the online copy', 'boxReplace', true), btn('Look again', 'boxAgain')),
  update: () => p('<strong>This app may need an update.</strong> Your plan was saved by a newer version. Reload the page. Nothing was saved over it.'),
  away: () => p('<strong>This device was away for about three months or more.</strong> Use the plan from your other devices, or combine both. If you combine, tasks you deleted elsewhere may come back.')
    + row(btn('Use the other plan', 'boxTake', true), btn('Combine', 'boxCombine')),
  full: () => p('<strong>Your plan is too big to sync.</strong> It is still here. Save a copy below, then delete old tasks and try again.')
    + row(btn('Try again', 'boxAgain', true)),
};

function whenText() {
  const d = new Date(boxSyncedAt());
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function statusText() {
  if (box.phase === 'waiting') return `${box.note} Your changes are kept on this device and sent later.`;
  if (box.phase === 'busy') return 'Syncing…';
  return whenText() ? `Synced ${whenText()}` : '';
}

function onHtml() {
  const warning = box.warning ? `<div class="box-note">${p(esc(box.warning))}${row(btn('OK', 'boxSeen'))}</div>` : '';
  if (view === 'stop') {
    return p('This device stops syncing and keeps its plan. The online copy and your other devices go on. If this is your only device, write down the code first.')
      + row(btn('Stop syncing here', 'boxStopNow', true), btn('Cancel', 'boxBack'));
  }
  if (view === 'delete') {
    return p('The online copy is deleted and all devices stop syncing. Each device keeps the plan it has. The code stops working.')
      + row(btn('Delete the online copy', 'boxDeleteNow', true), btn('Cancel', 'boxBack'));
  }
  if (NEEDS[box.phase]) return warning + NEEDS[box.phase]() + (box.phase === 'gone' ? '' : row(btn('Stop syncing here', 'boxAskStop')));
  if (showCode) return warning + codeHtml();
  return warning
    + row(btn('Sync now', 'boxNow', true), btn('Show code', 'boxToggleCode'), btn('Stop syncing here', 'boxAskStop'), btn('Delete the online copy', 'boxAskDelete'))
    + p('Lost a device? Delete the online copy, start again, and enter the new code on your other devices. The plan already on the lost device can\'t be removed.');
}

export function renderBox() {
  const el = root();
  if (!el) return;
  el.hidden = !boxServer();
  if (el.hidden) return;
  // The status changes by itself; redrawing the rest would take the focus or a half-typed code away.
  const body = !supported() ? p('Syncing needs a newer browser: Safari or iOS 16.4, Firefox 113, or a current Chrome or Edge.')
    : boxOn() ? onHtml() : offHtml();
  if (!el.querySelector('#box-body')) {
    el.innerHTML = '<h3 id="box-title">Your plan on other devices</h3><p id="box-state" class="sync-msg" role="status"></p><p id="box-msg" class="sync-msg err" role="alert"></p><div id="box-body"></div><div id="box-undo"></div>';
  }
  const target = el.querySelector('#box-body');
  if (target.dataset.html !== body) {
    const typed = document.getElementById('box-code-in')?.value;
    const focus = target.contains(document.activeElement) ? document.activeElement.dataset.click || document.activeElement.id : '';
    target.innerHTML = body;
    target.dataset.html = body;
    const input = document.getElementById('box-code-in');
    if (input && typed) input.value = typed;
    if (focus) (target.querySelector(`[data-click="${focus}"]`) || document.getElementById(focus) || target.querySelector('input, button'))?.focus();
  }
  const say = (id, text) => { const x = el.querySelector(id); if (x.textContent !== text) x.textContent = text; };
  say('#box-state', boxOn() && !NEEDS[box.phase] ? statusText() : working ? 'One moment…' : '');
  say('#box-msg', message);
  document.getElementById('box-code-in')?.setAttribute('aria-invalid', String(!!message));
  const undoHtml = box.took && !working ? row(btn('Undo: bring back what was here', 'boxUndo')) : '';
  const u = el.querySelector('#box-undo');
  if (u.innerHTML !== undoHtml) u.innerHTML = undoHtml;
}

function go(next) { view = next; message = ''; renderBox(); }

/** Run something slow: buttons off, and a message when it fails. */
async function work(fn) {
  if (working) return;
  working = true;
  message = '';
  renderBox();
  try { await fn(); } catch (e) { message = e.message || 'That did not work. Try again.'; }
  working = false;
  renderBox();
}

export function boxTurnOn() { return work(async () => { await boxStart(); view = ''; showCode = true; }); }
export function boxEnter() { go('enter'); document.getElementById('box-code-in')?.focus(); }
export function boxBack() { found = null; go(''); }
export async function boxLookUp(event) {
  event?.preventDefault();
  const typed = document.getElementById('box-code-in')?.value || '';
  await work(async () => {
    const { code, plan } = await boxFind(typed);
    found = { code, count: (plan.tasks || []).length };
    // Nothing here yet: there is nothing to ask.
    if (!hasPlan()) { await boxJoin(code, 'take'); found = null; view = ''; } else view = 'found';
  });
  if (view === 'enter') document.getElementById('box-code-in')?.focus();
}
function choose(how) {
  return work(async () => {
    if (found) await boxJoin(found.code, how); else await boxSync(how);
    found = null;
    view = '';
  });
}
export function boxCombine() { return choose('combine'); }
export function boxTake() { return choose('take'); }
export function boxReplace() { return choose('replace'); }
export function boxNow() { return boxSync(); }
export function boxAgain() { return boxRetry(); }
export function boxToggleCode() { showCode = !showCode; renderBox(); }
export async function boxCopy() {
  try { await navigator.clipboard.writeText(boxCode()); message = ''; } catch (e) { message = 'Copying did not work. Select the code and copy it.'; renderBox(); return; }
  const b = root()?.querySelector('[data-click="boxCopy"]');
  if (b) { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy code'; }, 2000); }
}
export function boxAskStop() { go('stop'); }
export function boxAskDelete() { go('delete'); }
export function boxStopNow() { showCode = false; view = ''; boxStop(); }
export function boxDeleteNow() {
  return work(async () => {
    try { await boxDelete(); } catch (e) { throw new Error('The online copy was not deleted: the server can not be reached. Try again.'); }
    showCode = false;
    view = '';
  });
}
export function boxUndo() { box.took = false; copyUndo(); renderBox(); }

export function initBoxUi() {
  box.onChange = renderBox;
  // The code must not be on the screen again when the panel is opened the next time.
  deps.dataClosed = () => { if (showCode) { showCode = false; renderBox(); } };
  renderBox();
}
