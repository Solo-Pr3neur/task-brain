import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { Box } from '../server/worker.js';
import { MAX_BYTES, addressKey, boxIdFromToken } from '../server/request.js';

// Stand-ins for Cloudflare's storage and limiters, so the rules run in Node. They don't prove how the real
// runtime orders two requests; that needs a run in Cloudflare's own local runtime.
const ORIGIN = 'http://localhost:8000';
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

function server(limits = {}) {
  const objects = new Map();
  const asked = [];
  const namespace = {
    idFromName: name => name,
    get: id => {
      if (!objects.has(id)) {
        const data = new Map();
        const storage = {
          kv: { get: k => structuredClone(data.get(k)), put: (k, v) => { data.set(k, structuredClone(v)); } },
          deleteAll: async () => { data.clear(); object.alarmAt = null; },
          setAlarm: async at => { object.alarmAt = at; },
        };
        const object = { data, alarmAt: null, box: new Box({ storage }) };
        objects.set(id, object);
      }
      return { fetch: (url, init) => objects.get(id).box.fetch(new Request(url, init)) };
    },
  };
  const limiter = name => {
    const used = new Map();
    return { limit: async ({ key }) => {
      asked.push([name, key]);
      used.set(key, (used.get(key) || 0) + 1);
      return { success: used.get(key) <= (limits[name] ?? Infinity) };
    } };
  };
  const env = {
    ALLOWED_ORIGINS: `https://example.test, ${ORIGIN}`,
    BOX_JURISDICTION: 'eu',
    BOXES: { jurisdiction: where => { assert.equal(where, 'eu'); return namespace; } },
    LIMIT_ADDRESS: limiter('address'), LIMIT_BOX: limiter('box'), LIMIT_NEW: limiter('new'),
  };
  const call = (method, { token = A, version, body, headers = {}, path = '/box' } = {}) => worker.fetch(new Request('https://server.test' + path, {
    method, body, duplex: body instanceof ReadableStream ? 'half' : undefined,
    headers: { Origin: ORIGIN, 'CF-Connecting-IP': '192.0.2.1', ...(token && { Authorization: `Bearer ${token}` }), ...(version && { 'Box-Version': version }), ...headers },
  }), env);
  return { call, env, objects, asked };
}
const bytes = async res => Buffer.from(await res.arrayBuffer()).toString();
const versionOf = res => res.headers.get('Box-Version');

test('make, read, replace', async () => {
  const { call } = server();
  assert.equal((await call('GET')).status, 404);
  const made = await call('PUT', { version: 'new', body: 'one' });
  assert.equal(made.status, 201);
  const got = await call('GET');
  assert.equal(await bytes(got), 'one');
  assert.equal(versionOf(got), versionOf(made));
  const next = await call('PUT', { version: versionOf(got), body: 'two' });
  assert.equal(next.status, 200);
  assert.notEqual(versionOf(next), versionOf(made));
  assert.equal(await bytes(await call('GET')), 'two');
});

test('two devices writing at once: one wins, the other is told to merge', async () => {
  const { call } = server();
  const version = versionOf(await call('PUT', { version: 'new', body: 'start' }));
  const both = await Promise.all(['phone', 'laptop'].map(body => call('PUT', { version, body })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  assert.equal(await bytes(await call('GET')), both[0].status === 200 ? 'phone' : 'laptop');
  const made = await Promise.all(['x', 'y'].map(body => call('PUT', { token: B, version: 'new', body })));
  assert.deepEqual(made.map(r => r.status).sort(), [201, 409]);
});

test('another token reaches another box, never this one', async () => {
  const { call } = server();
  const version = versionOf(await call('PUT', { version: 'new', body: 'mine' }));
  assert.equal((await call('GET', { token: B })).status, 404);
  assert.equal((await call('PUT', { token: B, version, body: 'theirs' })).status, 404);
  assert.equal((await call('DELETE', { token: B })).status, 204);
  assert.equal(await bytes(await call('GET')), 'mine');
});

test('a missing or odd token is refused before any box is touched; an id is not a token', async () => {
  const { call, objects } = server();
  for (const token of [null, 'x', A + 'a', A.toUpperCase(), `${A} `.repeat(2)]) {
    assert.equal((await call('GET', { token })).status, 401);
  }
  assert.equal(objects.size, 0);
  await call('PUT', { version: 'new', body: 'mine' });
  assert.equal((await call('GET', { token: await boxIdFromToken(A) })).status, 404);
});

test('the box id matches the app (fixed value)', async () => {
  assert.equal(await boxIdFromToken('dfb6c1a69712e0e33b1b293b8419129837a688c25647aaa58215948cec46c548'),
    '55b61e50e2c2dda2ccfbecf2882f65e99acc06b0313d6eed0980190dae674cdf');
});

test('too large is refused, with and without an honest length; the limit itself fits', async () => {
  const { call } = server();
  assert.equal((await call('PUT', { version: 'new', body: 'x', headers: { 'Content-Length': String(MAX_BYTES + 1) } })).status, 413);
  let sent = 0;
  const endless = new ReadableStream({ pull(c) { sent += 65536; c.enqueue(new Uint8Array(65536)); } });
  assert.equal((await call('PUT', { version: 'new', body: endless })).status, 413);
  assert.ok(sent < MAX_BYTES * 1.2, 'stops reading at the limit');
  assert.equal((await call('GET')).status, 404);
  assert.equal((await call('PUT', { version: 'new', body: new Uint8Array(MAX_BYTES) })).status, 201);
});

test('a save must say which version it replaces, and can not be empty', async () => {
  const { call } = server();
  assert.equal((await call('PUT', { body: 'x' })).status, 428);
  assert.equal((await call('PUT', { version: 'new' })).status, 400);
});

test('a deleted box is empty, stays deleted for other devices, and old versions never match a new one', async () => {
  const { call, objects } = server();
  const old = versionOf(await call('PUT', { version: 'new', body: 'one' }));
  assert.equal((await call('DELETE')).status, 204);
  assert.equal([...objects.values()][0].data.size, 0);
  assert.equal((await call('GET')).status, 404);
  assert.equal((await call('PUT', { version: old, body: 'late' })).status, 404);
  assert.equal((await call('DELETE')).status, 204);
  await call('PUT', { version: 'new', body: 'again' });
  assert.equal((await call('PUT', { version: old, body: 'late' })).status, 409);
});

test('only the file, its version and the day of use are stored', async () => {
  const { call, objects } = server();
  await call('PUT', { version: 'new', body: 'one' });
  const { data } = [...objects.values()][0];
  assert.deepEqual([...data.keys()], ['box', 'usedDay']);
  assert.equal(data.get('usedDay'), Math.floor(Date.now() / 86400000));
  assert.deepEqual(Object.keys(data.get('box')).sort(), ['bytes', 'version']);
});

test('limits: per address, per box, and for new boxes', async () => {
  const address = server({ address: 2 });
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await address.call('GET', { token: String(i).repeat(64) })).status);
  assert.deepEqual(codes, [404, 404, 429]);
  assert.equal((await address.call('GET', { headers: { 'CF-Connecting-IP': '192.0.2.2' } })).status, 404);

  const box = server({ box: 1 });
  await box.call('GET');
  const refused = await box.call('GET', { headers: { 'CF-Connecting-IP': '192.0.2.2' } });
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('Retry-After'), '60');

  const fresh = server({ new: 1 });
  const version = versionOf(await fresh.call('PUT', { version: 'new', body: 'x' }));
  assert.equal((await fresh.call('PUT', { token: B, version: 'new', body: 'x' })).status, 429);
  assert.equal((await fresh.call('PUT', { version, body: 'y' })).status, 200, 'saving goes on');
  assert.ok(!JSON.stringify(fresh.asked).includes(A), 'limiters never get the token');
});

test('an IPv6 home network counts as one address', () => {
  assert.equal(addressKey('2001:db8:1:2:aaaa::1'), addressKey('2001:0DB8:1:2::9'));
  assert.notEqual(addressKey('2001:db8:1:2::1'), addressKey('2001:db8:1:3::1'));
  assert.equal(addressKey('2001:db8::1'), '2001:db8:0:0');
  assert.equal(addressKey('192.0.2.1'), '192.0.2.1');
  assert.equal(addressKey(null), 'unknown');
});

test('only our pages may call it from a browser, and they can read every answer', async () => {
  const { call, objects } = server();
  for (const Origin of ['https://evil.test', 'null', 'http://localhost:8000.evil.test', '']) {
    const res = await call('PUT', { version: 'new', body: 'x', headers: { Origin } });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.equal(objects.size, 0);
  const pre = await call('OPTIONS', { token: null });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Authorization.*Box-Version/);
  for (const res of [await call('GET'), await call('GET', { token: null }), await call('POST', { body: 'x' }), await call('GET', { path: '/' })]) {
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
  }
});

test('a failure answers 503, and nothing of the request is logged', async () => {
  const { call, env } = server();
  env.BOXES.jurisdiction = () => { throw new Error(`broke on ${A} secret-body`); };
  const lines = [];
  const names = ['log', 'info', 'warn', 'error', 'debug'];
  const real = names.map(n => console[n]);
  names.forEach(n => { console[n] = (...a) => lines.push(a.join(' ')); });
  try {
    assert.equal((await call('PUT', { version: 'new', body: 'secret-body' })).status, 503);
  } finally { names.forEach((n, i) => { console[n] = real[i]; }); }
  assert.deepEqual(lines, ['box request failed Error']);
});

test('a box is removed after a year without use, and reading counts as use', async t => {
  const DAY = 86400000;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T12:00:00Z') });
  const { call, objects } = server();
  await call('PUT', { version: 'new', body: 'one' });
  const object = [...objects.values()][0];
  /** Let days pass; Cloudflare's part is to call alarm() at the planned time. */
  const pass = async days => {
    const end = Date.now() + days * DAY;
    while (object.alarmAt !== null && object.alarmAt <= end) {
      t.mock.timers.setTime(object.alarmAt);
      object.alarmAt = null;
      await object.box.alarm();
    }
    t.mock.timers.setTime(end);
  };
  await pass(360);
  assert.equal((await call('GET')).status, 200);
  await pass(360);
  assert.equal(await bytes(await call('GET')), 'one', 'kept: it was read in between');
  await pass(366 + 30);
  assert.equal((await call('GET')).status, 404);
  assert.equal(object.data.size, 0);
  assert.equal(object.alarmAt, null, 'no more checks for a removed box');
  assert.equal((await call('PUT', { version: 'new', body: 'back' })).status, 201, 'a device can put its plan back');
});

test('without a clear place for the boxes nothing is stored', async () => {
  for (const place of [undefined, '', 'EU', 'us']) {
    const { call, env, objects } = server();
    env.BOX_JURISDICTION = place;
    const real = console.error;
    console.error = () => {};
    try { assert.equal((await call('PUT', { version: 'new', body: 'x' })).status, 503); } finally { console.error = real; }
    assert.equal(objects.size, 0);
  }
});
