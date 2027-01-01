import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the privacy page is linked where people decide, and loads nothing from elsewhere', () => {
  assert.match(read('index.html'), /href="privacy\.html"/);
  assert.match(read('js/box-ui.js'), /href="privacy\.html"/);
  assert.doesNotMatch(read('privacy.html'), /<(script|img|iframe)[^>]+src=|<link[^>]+href="http/);
});

test('the privacy page matches what the server does', () => {
  const page = read('privacy.html');
  const server = read('server/worker.js');
  // "about 12 to 13 months": a year, checked every 30 days.
  assert.match(page, /12 to 13 months/);
  assert.match(server, /KEEP_DAYS = 366;/);
  assert.match(server, /CHECK_DAYS = 30;/);
  // "request logs are switched off" and "stored in the EU".
  const online = read('server/wrangler.staging.jsonc');
  assert.match(online, /"observability": \{ "enabled": false, "logs": \{ "enabled": false, "invocation_logs": false \} \}/);
  assert.match(online, /"BOX_JURISDICTION": "eu"/);
});

test('every other host the app loads from or sends to is named on the privacy page', () => {
  const hosts = [...read('index.html').matchAll(/<(?:script|link|img)[^>]+(?:src|href)="https?:\/\/([^/"]+)/g)].map(m => m[1]);
  for (const h of hosts) assert.ok(read('privacy.html').includes(h), h);
});
