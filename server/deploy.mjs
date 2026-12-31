/**
 * Put a box server online and check it with one made-up box: node deploy.mjs staging
 * Run by the owner, never by an agent. The RESULT lines hold no account name or token.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const place = process.argv[2];
if (place !== 'staging') { console.log('Usage: node deploy.mjs staging'); process.exit(2); }
const file = join(import.meta.dirname, `wrangler.${place}.jsonc`);
const config = JSON.parse((await readFile(file, 'utf8')).replace(/^\s*\/\/.*$/gm, ''));
const origin = config.vars.ALLOWED_ORIGINS.split(',')[0].trim();
const WRANGLER = process.env.BOX_WRANGLER || join(import.meta.dirname, 'node_modules/wrangler/bin/wrangler.js');
const token = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
const wait = ms => new Promise(r => setTimeout(r, ms));

const results = [];
let good = true;
function note(label, ok, got = '') {
  good &&= ok;
  results.push(`${label}: ${ok ? 'ok' : `NOT OK ${got}`}`);
  console.log('  ' + results.at(-1));
}
function finish() {
  console.log(`\n----- RESULT, please paste this back -----\n${results.join('\n')}\nserver ${place}: ${good ? 'READY' : 'NOT READY'}\n------------------------------------------`);
  process.exit(good ? 0 : 1);
}

function wrangler(args, { quiet = false, env = {} } = {}) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [WRANGLER, ...args], {
      stdio: quiet ? 'ignore' : 'inherit',
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', ...env },
    });
    child.on('error', fail);
    child.on('exit', code => done(code === 0));
  });
}

const call = (url, method, t, { version, body, from = origin } = {}) => fetch(url, {
  method, body, signal: AbortSignal.timeout(15000),
  headers: { Origin: from, Authorization: `Bearer ${t}`, ...(version && { 'Box-Version': version }) },
});

if (!await wrangler(['whoami', '--json'], { quiet: true })) {
  console.log('Not logged in to Cloudflare. Nothing was changed. Do the login step first.');
  process.exit(1);
}

const folder = await mkdtemp(join(tmpdir(), 'box-deploy-'));
let url;
try {
  const out = join(folder, 'out.ndjson');
  const ok = await wrangler(['deploy', '--config', file, '--strict'], { env: { WRANGLER_OUTPUT_FILE_PATH: out } });
  note('put online', ok, '(see the message above)');
  if (!ok) finish();
  const lines = (await readFile(out, 'utf8')).trim().split('\n').map(l => JSON.parse(l));
  const target = lines.find(l => l.type === 'deploy')?.targets?.find(t => /^https?:/.test(t));
  note('address given', !!target);
  if (!target) finish();
  url = new URL('/box', target).href;
} finally { await rm(folder, { recursive: true, force: true }); }

// A new address takes a while to work everywhere: wait for five good answers in a row.
let inARow = 0;
for (const end = Date.now() + 180000; inARow < 5 && Date.now() < end; await wait(1000)) {
  try {
    const res = await call(url, 'OPTIONS', token());
    inARow = res.status === 204 && res.headers.get('Access-Control-Allow-Origin') === origin ? inARow + 1 : 0;
  } catch { inARow = 0; }
}
note('address works', inARow === 5, 'within 3 minutes');
if (inARow < 5) finish();

const t = token();
try {
  const made = await call(url, 'PUT', t, { version: 'new', body: 'made-up test file' });
  note('make a box in the EU', made.status === 201, made.status);
  const got = await call(url, 'GET', t);
  note('read it back', got.status === 200 && await got.text() === 'made-up test file', got.status);
  const both = await Promise.all(['a', 'b'].map(body => call(url, 'PUT', t, { version: got.headers.get('Box-Version'), body })));
  const codes = both.map(r => r.status).sort().join(' and ');
  note('two saves at once', codes === '200 and 409', codes);
  const other = await call(url, 'GET', token());
  note('another code sees nothing', other.status === 404, other.status);
  const site = await call(url, 'GET', t, { from: 'https://elsewhere.invalid' });
  note('other websites are refused', site.status === 403, site.status);
} catch (e) { note('check', false, e.name); }
try {
  const gone = await call(url, 'DELETE', t);
  note('test box removed', gone.status === 204 && (await call(url, 'GET', t)).status === 404, gone.status);
} catch (e) { note('test box removed', false, e.name); }
finish();
