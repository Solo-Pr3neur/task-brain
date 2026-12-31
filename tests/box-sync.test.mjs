import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.js';
import { server, ORIGIN } from './box-fake.mjs';

let store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.document = { getElementById: () => null };
globalThis.location = { hostname: 'localhost' };

const { state, normalizeTask, seedYearRhythm } = await import('../js/state.js');
const { save, getPersistPayload, applyPersistPayload } = await import('../js/storage.js');
const { samePlan } = await import('../js/merge.js');
const { sealPlan, openPlan, keysFromCode } = await import('../js/box-crypto.js');
const S = await import('../js/box-sync.js');

const DAY = 86400000;
let net; let down; let hook;

/** Several devices in one process: each has its own storage, and the plan in memory is swapped with it. */
let current = null;
const devices = {};
function on(name) {
  if (current) devices[current] = { store, plan: structuredClone(getPersistPayload()), phase: S.box.phase, warning: S.box.warning };
  const d = devices[name] || { store: new Map(), plan: { version: 11, tasks: [], yearRhythm: seedYearRhythm('2026-01-05') }, phase: 'off', warning: '' };
  current = name;
  store = d.store;
  S.box.phase = d.phase;
  S.box.warning = d.warning;
  applyPersistPayload(structuredClone(d.plan));
}
beforeEach(() => {
  current = null;
  for (const k of Object.keys(devices)) delete devices[k];
  net = server();
  down = false;
  hook = null;
  globalThis.fetch = async (url, init) => {
    if (down) throw new TypeError('Failed to fetch');
    const before = hook && await hook(init);
    if (before) return before;
    const headers = { Origin: ORIGIN, 'CF-Connecting-IP': '192.0.2.1', ...init.headers };
    return worker.fetch(new Request(url, { method: init.method, body: init.body, headers }), net.env);
  };
});
const add = (id, name = id) => { state.tasks.push(normalizeTask({ id, name })); save(); };
const names = () => state.tasks.map(t => t.name).sort();
const stored = () => [...net.objects.values()].map(o => o.data.get('box')).filter(Boolean);
const mark = () => JSON.parse(store.get('tb-box-mark'));
async function pair() {
  on('phone'); add('a');
  await S.boxStart();
  const code = S.boxCode();
  on('laptop');
  await S.boxJoin((await S.boxFind(code)).code, 'take');
  return code;
}

test('one device starts, another joins with the code, edits go both ways', async () => {
  const code = await pair();
  assert.deepEqual(names(), ['a']);
  add('b'); await S.boxSync();
  on('phone'); add('c'); await S.boxSync();
  assert.deepEqual(names(), ['a', 'b', 'c']);
  on('laptop'); await S.boxSync();
  assert.deepEqual(names(), ['a', 'b', 'c']);
  assert.equal(S.box.phase, 'ready');
  assert.equal(stored().length, 1);
  assert.ok(!Buffer.from(stored()[0].bytes).includes('"name"'));
  assert.equal(S.boxCode(), code);
});

test('with nothing new, nothing is sent, also when the order of tasks differs', async () => {
  await pair();
  add('b'); await S.boxSync();
  on('phone'); add('c'); await S.boxSync();
  on('laptop'); await S.boxSync();
  const version = stored()[0].version;
  for (const d of ['phone', 'laptop', 'phone', 'laptop']) { on(d); state.tasks.reverse(); await S.boxSync(); }
  assert.equal(stored()[0].version, version);
});

test('a deleted task stays deleted on the other device', async () => {
  await pair();
  state.tasks = []; save(); await S.boxSync();
  on('phone'); await S.boxSync();
  assert.deepEqual(names(), []);
});

test('another device saves in between: merged and sent again, nothing lost', async () => {
  const code = await pair();
  const k = await keysFromCode(code);
  add('mine');
  let once = true;
  hook = async init => {
    if (init.method !== 'PUT' || !once) return;
    once = false;
    const box = stored()[0];
    const { rev, plan } = await openPlan(k.key, new Uint8Array(box.bytes));
    plan.tasks.push({ ...normalizeTask({ id: 'theirs', name: 'theirs' }), updatedAt: new Date().toISOString() });
    box.bytes = await sealPlan(k.key, rev + 1, plan);
    box.version = 'other';
    [...net.objects.values()].find(o => o.data.get('box')).data.set('box', box);
  };
  await S.boxSync();
  assert.deepEqual(names(), ['a', 'mine', 'theirs']);
  assert.deepEqual((await openPlan(k.key, new Uint8Array(stored()[0].bytes))).plan.tasks.map(t => t.name).sort(), ['a', 'mine', 'theirs']);
});

test('an edit made while a save is on its way is not lost', async () => {
  await pair();
  add('b');
  hook = init => { if (init.method === 'PUT') { hook = null; add('late'); } };
  await S.boxSync();
  await S.boxSync();
  on('phone'); await S.boxSync();
  assert.deepEqual(names(), ['a', 'b', 'late']);
});

test('no network: the edit waits and goes out later', async () => {
  await pair();
  down = true;
  add('b'); await S.boxSync();
  assert.equal(S.box.phase, 'waiting');
  down = false;
  await S.boxSync();
  assert.equal(S.box.phase, 'ready');
  on('phone'); await S.boxSync();
  assert.deepEqual(names(), ['a', 'b']);
});

test('the answer to a save gets lost: no alarm, no second copy', async () => {
  await pair();
  add('b');
  hook = async init => {
    if (init.method !== 'PUT') return;
    hook = null;
    await globalThis.fetch('http://localhost:8787/box', init);
    throw new TypeError('connection lost');
  };
  await S.boxSync();
  assert.equal(S.box.phase, 'waiting');
  await S.boxSync();
  assert.equal(S.box.phase, 'ready');
  assert.equal(S.box.warning, '');
});

test('the answer to the very first save gets lost: the same box is used, not a second one', async () => {
  on('phone'); add('a');
  hook = async init => {
    if (init.method !== 'PUT') return;
    hook = null;
    await globalThis.fetch('http://localhost:8787/box', init);
    throw new TypeError('connection lost');
  };
  await S.boxStart();
  assert.equal(S.box.phase, 'waiting');
  await S.boxSync();
  assert.equal(S.box.phase, 'ready');
  assert.equal(stored().length, 1);
});

test('an older copy comes back: noticed, merged, and saved again with a higher number', async () => {
  await pair();
  const object = [...net.objects.values()].find(o => o.data.get('box'));
  const old = structuredClone(object.data.get('box'));
  add('b'); await S.boxSync();
  const { rev } = mark();
  object.data.set('box', old);
  await S.boxSync();
  assert.deepEqual(names(), ['a', 'b']);
  assert.match(S.box.warning, /older copy/);
  assert.equal(mark().rev, rev + 1);
  on('phone'); await S.boxSync();
  assert.deepEqual(names(), ['a', 'b']);
});

test('split histories with a higher number do not cost an edit (review finding 2)', async () => {
  await pair();
  const object = [...net.objects.values()].find(o => o.data.get('box'));
  const five = structuredClone(object.data.get('box'));
  add('laptop edit'); await S.boxSync();
  object.data.set('box', five); // the server shows the phone the copy from before
  on('phone'); add('p1'); await S.boxSync(); add('p2'); await S.boxSync();
  on('laptop'); await S.boxSync();
  assert.deepEqual(names(), ['a', 'laptop edit', 'p1', 'p2']);
});

test('a deleted box does not come back by itself; the plan stays; a new start uses a new code', async () => {
  const code = await pair();
  on('phone'); await S.boxDelete();
  assert.equal(S.boxOn(), false);
  assert.deepEqual(names(), ['a']);
  on('laptop'); add('b'); await S.boxSync();
  assert.equal(S.box.phase, 'gone');
  assert.equal(stored().length, 0);
  assert.deepEqual(names(), ['a', 'b']);
  await S.boxStart();
  assert.notEqual(S.boxCode(), code);
  assert.equal(stored().length, 1);
});

test('a box that does not open blocks saving until the user decides', async () => {
  await pair();
  const object = [...net.objects.values()].find(o => o.data.get('box'));
  const bad = object.data.get('box');
  bad.bytes = bad.bytes.slice(0, -1);
  add('b'); await S.boxSync();
  assert.equal(S.box.phase, 'damaged');
  assert.equal(stored()[0].bytes.length, bad.bytes.length);
  await S.boxSync('replace');
  assert.equal(S.box.phase, 'ready');
  on('phone'); await S.boxSync();
  assert.deepEqual(names(), ['a', 'b']);
});

test('an answer that is not from our server is never taken for an empty box', async () => {
  await pair();
  hook = () => new Response('<html>Hotel login</html>', { status: 200 });
  add('b'); await S.boxSync();
  assert.equal(S.box.phase, 'waiting');
  assert.deepEqual(names(), ['a', 'b']);
});

test('a plan from a newer app is not saved over', async () => {
  const code = await pair();
  const k = await keysFromCode(code);
  const box = stored()[0];
  const { rev, plan } = await openPlan(k.key, new Uint8Array(box.bytes));
  const bytes = await sealPlan(k.key, rev + 1, { ...plan, version: 999 });
  [...net.objects.values()].find(o => o.data.get('box')).data.set('box', { version: 'v', bytes });
  add('b'); await S.boxSync();
  assert.equal(S.box.phase, 'update');
  assert.equal(stored()[0].version, 'v');
  await assert.rejects(S.boxFind(code), /newer version/);
});

test('away for months: asks first, and either answer works', async () => {
  for (const [how, expected] of [['take', ['a']], ['combine', ['a', 'offline']]]) {
    await pair();
    add('offline');
    store.set('tb-box-mark', JSON.stringify({ ...mark(), at: new Date(Date.now() - 100 * DAY).toISOString() }));
    await S.boxSync();
    assert.equal(S.box.phase, 'away');
    assert.deepEqual(names(), ['a', 'offline']);
    await S.boxSync(how);
    assert.deepEqual(names(), expected);
    assert.equal(S.box.phase, 'ready');
    if (how === 'take') assert.match(store.get('tb-before-load'), /offline/, 'kept for Undo');
    current = null; delete devices.phone; delete devices.laptop;
  }
});

test('an answer given while a round is running still counts', async () => {
  await pair();
  add('own');
  hook = async init => { if (init.method === 'GET') { hook = null; await new Promise(r => setTimeout(r, 20)); } };
  const first = S.boxSync();
  const second = S.boxSync('take');
  await first; await second;
  assert.match(store.get('tb-before-load') || '', /own/);
});

test('a plan taken in from sync is also sent on to GitHub', async () => {
  await pair();
  add('b'); await S.boxSync();
  on('phone');
  store.delete('tb-dirty');
  await S.boxSync();
  assert.equal(store.get('tb-dirty'), '1');
});

test('switching sync off during a round: nothing is stored or sent afterwards', async () => {
  await pair();
  add('b');
  hook = init => { if (init.method === 'GET') { hook = null; S.boxStop(); } };
  const version = stored()[0].version;
  await S.boxSync();
  assert.equal(store.has('tb-box-mark'), false);
  assert.equal(store.has('tb-box-code'), false);
  assert.equal(S.box.phase, 'off');
  assert.equal(stored()[0].version, version);
});

test('a wrong code finds nothing and changes nothing', async () => {
  await pair();
  on('tablet'); add('own');
  await assert.rejects(S.boxFind('01234-56789-ABCDE-FGHJK-MNPQR-S3T5B'), /no plan for this code/);
  await assert.rejects(S.boxFind('nonsense'), e => e.code === 'bad-code');
  assert.equal(S.boxOn(), false);
  assert.equal(stored().length, 1);
});

test('only addresses with a server of their own have encrypted sync', () => {
  assert.equal(S.boxServer('localhost'), 'http://localhost:8787/box');
  for (const host of ['shijin.anastasov.eu', 'x.vercel.app', '', 'constructor']) assert.equal(S.boxServer(host), '');
});

test('samePlan sees content, not order or save time', () => {
  const p = { version: 20, updatedAt: '1', tasks: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] };
  assert.ok(samePlan(p, { ...p, updatedAt: '2', tasks: [{ name: 'B', id: 'b' }, { id: 'a', name: 'A' }] }));
  assert.ok(!samePlan(p, { ...p, tasks: [{ id: 'a', name: 'A' }] }));
  assert.ok(!samePlan(p, { ...p, tasks: [{ id: 'a', name: 'A2' }, { id: 'b', name: 'B' }] }));
  assert.ok(!samePlan(p, { ...p, domainColors: { x: 1 } }));
});

test('a plan saved by an older version is upgraded before it is merged', async () => {
  const code = await pair();
  const { key } = await keysFromCode(code);
  const old = { ...structuredClone(getPersistPayload()), version: 20 };
  old.yearRhythm.dayBlocks = [];
  const box = [...net.objects.values()].map(o => o.data).find(d => d.get('box'));
  box.set('box', { ...box.get('box'), bytes: await sealPlan(key, 9, old) });
  await S.boxSync();
  assert.equal(S.box.phase, 'ready');
  assert.deepEqual(state.yearRhythm.dayBlocks.map(b => b.name), ['Deep work', 'Training']);
});
