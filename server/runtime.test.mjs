/** The box server in Cloudflare's own local runtime. Needs `npm install` here; no account and nothing online. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ORIGIN = 'http://localhost:8000';
const LIMIT = 2 * 1024 * 1024;
const token = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
let base; let child; let folder; let output = '';

const freePort = () => new Promise(done => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
});

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'box-server-'));
  const [port, inspector] = [await freePort(), await freePort()];
  base = `http://127.0.0.1:${port}/box`;
  child = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--ip', '127.0.0.1', '--port', port,
    '--inspector-port', inspector, '--persist-to', folder, '--show-interactive-dev-session=false'],
  { cwd: import.meta.dirname, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  child.stdout.on('data', d => { output += d; });
  child.stderr.on('data', d => { output += d; });
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) break;
    try { await fetch(base); return; } catch { await new Promise(r => setTimeout(r, 200)); }
  }
  throw new Error('The local server did not start:\n' + output);
});

after(async () => {
  if (child && child.exitCode === null) {
    const gone = new Promise(r => child.once('exit', r));
    child.kill('SIGTERM');
    await gone;
  }
  await rm(folder, { recursive: true, force: true });
});

const call = (method, t, { version, body } = {}) => fetch(base, {
  method, body, headers: { Origin: ORIGIN, Authorization: `Bearer ${t}`, ...(version && { 'Box-Version': version }) },
});

const mine = token();

test('make, read back every byte, replace', async () => {
  const file = crypto.getRandomValues(new Uint8Array(50000));
  const made = await call('PUT', mine, { version: 'new', body: file });
  assert.equal(made.status, 201, output);
  const got = await call('GET', mine);
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), file);
  assert.equal(got.headers.get('Box-Version'), made.headers.get('Box-Version'));
  assert.equal(got.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

test('eight devices writing at once, ten times: exactly one wins each time', async () => {
  for (let round = 0; round < 10; round++) {
    const version = (await call('GET', mine)).headers.get('Box-Version');
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) => call('PUT', mine, { version, body: `${round}-${i}` })));
    assert.deepEqual(all.map(r => r.status).sort(), [200, ...Array(7).fill(409)]);
    assert.equal(await (await call('GET', mine)).text(), `${round}-${all.findIndex(r => r.status === 200)}`);
  }
});

test('another token sees nothing, a missing one is refused', async () => {
  assert.equal((await call('GET', token())).status, 404);
  assert.equal((await call('GET', '')).status, 401);
});

test('the largest file fits, one byte more is refused', async () => {
  const t = token();
  const made = await call('PUT', t, { version: 'new', body: new Uint8Array(LIMIT).fill(7) });
  assert.equal(made.status, 201);
  assert.equal((await (await call('GET', t)).arrayBuffer()).byteLength, LIMIT);
  assert.equal((await call('PUT', t, { version: made.headers.get('Box-Version'), body: new Uint8Array(LIMIT + 1) })).status, 413);
});

test('a deleted box is gone, refuses late saves, and can be made again', async () => {
  const old = (await call('GET', mine)).headers.get('Box-Version');
  assert.equal((await call('DELETE', mine)).status, 204);
  assert.equal((await call('GET', mine)).status, 404);
  assert.equal((await call('PUT', mine, { version: old, body: 'late' })).status, 404);
  assert.equal((await call('PUT', mine, { version: 'new', body: 'again' })).status, 201);
  assert.equal((await call('PUT', mine, { version: old, body: 'late' })).status, 409);
});

test('many new boxes from one address are refused', async () => {
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await call('PUT', token(), { version: 'new', body: 'x' })).status);
  assert.ok(codes.includes(429), codes.join());
});

test('no token or file shows up in the output', () => {
  assert.ok(!output.includes(mine) && !output.includes('again'), output);
});
