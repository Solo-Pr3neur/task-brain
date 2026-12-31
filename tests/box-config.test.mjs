import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.document = { getElementById: () => null };
const { boxServer } = await import('../js/box-sync.js');
const read = name => JSON.parse(readFileSync(new URL(`../server/${name}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));

test('the staging server keeps boxes in the EU, logs nothing, and serves only the staging site', () => {
  const c = read('wrangler.staging.jsonc');
  assert.equal(c.vars.BOX_JURISDICTION, 'eu');
  assert.equal(c.observability.enabled, false);
  assert.equal(c.observability.logs.invocation_logs, false);
  assert.equal(c.preview_urls, false);
  assert.equal(c.vars.ALLOWED_ORIGINS, 'https://task-brain-pi.vercel.app');
  // The app at that address asks this very server, and no other address does.
  assert.ok(boxServer('task-brain-pi.vercel.app').startsWith(`https://${c.name}.`));
});

test('apart from name, place, website and counters, staging runs with the settings that are tested locally', () => {
  const local = read('wrangler.jsonc');
  const online = read('wrangler.staging.jsonc');
  for (const key of ['main', 'compatibility_date', 'durable_objects', 'migrations', 'observability']) assert.deepEqual(online[key], local[key], key);
  assert.deepEqual(online.ratelimits.map(r => [r.name, r.simple]), local.ratelimits.map(r => [r.name, r.simple]));
  assert.notEqual(online.name, local.name);
});
