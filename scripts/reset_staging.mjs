#!/usr/bin/env node
/**
 * Reset the staging data repo for a clean test round.
 *
 *   node scripts/reset_staging.mjs --prod <owner>/task-brain-data --staging <owner>/task-brain-data-staging          (dry run)
 *   node scripts/reset_staging.mjs --prod <owner>/task-brain-data --staging <owner>/task-brain-data-staging --apply
 *
 * The repos can also come from TASK_BRAIN_PROD_REPO and TASK_BRAIN_STAGING_REPO.
 * It copies data.json from production into staging and empties agent/results.json in staging, through the
 * GitHub Contents API with your `gh` login (the way the app and the runner write). It reads production
 * and never writes it: a staging repo named like the production one is refused.
 * Afterwards, pull on each staging device before editing, or unsaved local edits merge old records back.
 */
import { execFileSync } from 'node:child_process';
import { PRODUCTION_DATA_REPO } from '../js/sync.js';
import { RESULTS_PATH } from '../js/agent-core.js';

export const DATA_PATH = 'data.json';
export const EMPTY_RESULTS = JSON.stringify({ version: 1, runs: [] }, null, 2) + '\n';
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;

export function parseArgs(argv, env = {}) {
  const out = { prod: env.TASK_BRAIN_PROD_REPO || null, staging: env.TASK_BRAIN_STAGING_REPO || null, apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--prod' || a === '--staging') {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) throw new Error(`${a} needs a value (owner/repo)`);
      out[a.slice(2)] = v;
      i++;
    } else throw new Error(`unknown argument: ${a}`);
  }
  return out;
}

/** Throws unless prod and staging are two different owner/repo names and staging isn't the production repo. */
export function checkRepos({ prod, staging }) {
  if (!prod || !staging) throw new Error('give both --prod and --staging (owner/repo)');
  for (const r of [prod, staging]) if (!REPO_RE.test(r)) throw new Error(`not an owner/repo name: ${r}`);
  if (prod.toLowerCase() === staging.toLowerCase()) throw new Error('prod and staging are the same repo');
  if (staging.split('/')[1].toLowerCase() === PRODUCTION_DATA_REPO) {
    throw new Error(`refusing to write to ${staging}: that is the production data repo`);
  }
}

/** Contents API through `gh`: readText(repo, path) → string | null; sha(repo, path) → sha | null; put(...). */
export function ghStore() {
  const gh = (args, input) => execFileSync('gh', ['api', ...args], {
    encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
  });
  const notFound = e => /HTTP 404/.test(String(e.stderr || e.message || ''));
  const url = (repo, p) => `repos/${repo}/contents/${p}`;
  return {
    readText(repo, p) {
      try { return gh(['-H', 'Accept: application/vnd.github.raw', url(repo, p)]); }
      catch (e) { if (notFound(e)) return null; throw e; }
    },
    sha(repo, p) {
      try { return JSON.parse(gh([url(repo, p)])).sha || null; }
      catch (e) { if (notFound(e)) return null; throw e; }
    },
    put(repo, p, content, message, sha) {
      const body = { message, content: Buffer.from(content, 'utf8').toString('base64'), ...(sha ? { sha } : {}) };
      gh(['-X', 'PUT', url(repo, p), '--input', '-'], JSON.stringify(body));
    },
  };
}

/** Plans (and with apply, makes) the two writes. Returns the list of planned steps. */
export function resetStaging({ prod, staging, apply = false }, store, log = console.log) {
  checkRepos({ prod, staging });
  const data = store.readText(prod, DATA_PATH);
  if (data == null) throw new Error(`${prod} has no ${DATA_PATH}`);
  JSON.parse(data); // refuse to copy a broken file
  const steps = [
    { path: DATA_PATH, content: data, message: `Reset staging: data.json from ${prod}` },
    { path: RESULTS_PATH, content: EMPTY_RESULTS, message: 'Reset staging: empty agent/results.json' },
  ];
  for (const s of steps) {
    const current = store.readText(staging, s.path);
    s.unchanged = current === s.content;
    log(`${apply ? 'write' : 'would write'} ${staging}/${s.path}${s.unchanged ? ' (already the same, skipped)' : ''}`);
    if (apply && !s.unchanged) store.put(staging, s.path, s.content, s.message, store.sha(staging, s.path));
  }
  log(apply ? 'Done. Pull on each staging device before editing.' : 'Dry run: nothing changed. Add --apply to write.');
  return steps;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    resetStaging(parseArgs(process.argv.slice(2), process.env), ghStore());
  } catch (e) {
    console.error(`reset-staging: ${e.message}`);
    process.exitCode = 1;
  }
}
