#!/usr/bin/env node
/**
 * Desktop runner for assistant work. A systemd user timer runs it every few minutes
 * (scripts/agent-runner/install.sh). Each tick:
 *   1. refresh a read-only clone of the private data repo (fetch + reset; uses the desktop's `gh` login)
 *   2. find due work: open tasks assigned to the assistant, errands whose time has come
 *   3. run each one in its own folder with the chosen worker (Claude Code or Ollama)
 *   4. write the outcome to agent/results.json through the GitHub Contents API (`gh api`), the same way
 *      the app writes data.json. The runner never pushes with git, so the clone has no local commits.
 * The app reads agent/results.json and shows the results; the runner never edits data.json.
 *
 * Usage:
 *   node scripts/agent_runner.mjs              one tick
 *   node scripts/agent_runner.mjs --dry-run    show what is due, run nothing
 *   node scripts/agent_runner.mjs --status     runner state and recent runs
 *   node scripts/agent_runner.mjs --no-push    run, but keep results in the clone only (testing; the next
 *                                              tick resets the clone and drops them)
 *
 * Settings (environment, or ~/.config/task-brain-agent/env for the service):
 *   TB_DATA_REPO      owner/repo of the private data repo   (required)
 *   TB_AGENT_HOME     clone, run folders and lock           (~/.local/share/task-brain-agent)
 *   TB_CLAUDE_MODEL   model alias for Claude Code           (sonnet: easier on plan limits than opus)
 *   TB_CLAUDE_BIN     path to the claude CLI                (claude)
 *   OLLAMA_HOST       Ollama URL                            (http://127.0.0.1:11434)
 *   TB_OLLAMA_MODEL   local model                           (qwen2.5:7b)
 *   TB_MAX_RUNS       runs per tick at most                 (3)
 *   TB_TIMEOUT_MIN    minutes before a run is stopped       (20)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  RESULTS_PATH, dueWork, buildPrompt, planSnapshot, addRun, runsFor,
} from '../js/agent-core.js';
import { runClaude, runOllama } from './lib/workers.mjs';

const HEARTBEAT_MIN = 180;
const TEXT_EXT = new Set(['.md', '.txt', '.csv', '.json', '.html', '.ics', '.tsv']);
const MAX_FILE_TEXT = 40000;
const MAX_FILES_TEXT = 60000;
const MAX_OUTPUT = 30000;

export function config(env = process.env) {
  const home = env.TB_AGENT_HOME || path.join(os.homedir(), '.local/share/task-brain-agent');
  return {
    dataRepo: env.TB_DATA_REPO || '',
    home,
    repoDir: path.join(home, 'data-repo'),
    runsDir: path.join(home, 'runs'),
    claudeModel: env.TB_CLAUDE_MODEL || 'sonnet',
    claudeBin: env.TB_CLAUDE_BIN || 'claude',
    ollamaHost: (env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, ''),
    ollamaModel: env.TB_OLLAMA_MODEL || 'qwen2.5:7b',
    maxRuns: Math.max(1, Number(env.TB_MAX_RUNS) || 3),
    timeoutMs: Math.max(1, Number(env.TB_TIMEOUT_MIN) || 20) * 60000,
  };
}

const log = (...a) => console.log(new Date().toISOString(), ...a);
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function acquireLock(cfg) {
  fs.mkdirSync(cfg.home, { recursive: true });
  const lock = path.join(cfg.home, 'runner.lock');
  try {
    const pid = Number(fs.readFileSync(lock, 'utf8'));
    if (pid && pid !== process.pid) {
      try { process.kill(pid, 0); return null; } catch (e) { /* stale lock: that process is gone */ }
    }
  } catch (e) { /* no lock yet */ }
  fs.writeFileSync(lock, String(process.pid));
  return () => { try { fs.unlinkSync(lock); } catch (e) {} };
}

/**
 * The clone only mirrors GitHub: every tick resets it to the remote default branch. Results are
 * written through the API (publishResults), so there is never a local commit to keep.
 */
function syncRepo(cfg) {
  if (!fs.existsSync(path.join(cfg.repoDir, '.git'))) {
    log(`cloning ${cfg.dataRepo} → ${cfg.repoDir}`);
    fs.mkdirSync(path.dirname(cfg.repoDir), { recursive: true });
    execFileSync('gh', ['repo', 'clone', cfg.dataRepo, cfg.repoDir], { stdio: 'inherit' });
  }
  git(cfg.repoDir, 'fetch', '--quiet', 'origin');
  let upstream = 'origin/main';
  try { upstream = git(cfg.repoDir, 'rev-parse', '--abbrev-ref', 'origin/HEAD'); } catch (e) { /* no origin/HEAD: assume main */ }
  git(cfg.repoDir, 'reset', '--quiet', '--hard', upstream);
}

/** Blob sha of agent/results.json at the clone's HEAD (what GitHub has), or null if it is not there yet. */
function headSha(cfg) {
  try { return git(cfg.repoDir, 'rev-parse', `HEAD:${RESULTS_PATH}`); } catch (e) { return null; }
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}

function writeResults(cfg, results) {
  const file = path.join(cfg.repoDir, RESULTS_PATH);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(results, null, 2) + '\n');
}

/**
 * Writes files in the data repo through the GitHub Contents API with the desktop's `gh` login.
 * get(path) → { sha } | null;  put({ path, content, message, sha }) → { sha }.
 * Errors carry `status` (the HTTP code) so publishResults can tell a stale sha from a real failure.
 */
export function ghContents(repo) {
  const api = (args, input) => {
    try {
      return JSON.parse(execFileSync('gh', ['api', ...args], {
        encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
      }) || 'null');
    } catch (e) {
      const text = String(e.stderr || e.message || '');
      const m = text.match(/HTTP (\d{3})/);
      const err = new Error(`gh api ${args[args.length - 1]}: ${text.trim().split('\n').pop()}`);
      err.status = m ? Number(m[1]) : null;
      throw err;
    }
  };
  const url = p => `repos/${repo}/contents/${p}`;
  return {
    get(p) {
      try { return { sha: api([url(p)]).sha }; } catch (e) { if (e.status === 404) return null; throw e; }
    },
    put({ path: p, content, message, sha }) {
      const body = {
        message, content: Buffer.from(content, 'utf8').toString('base64'),
        committer: { name: 'task-brain-agent', email: 'task-brain-agent@users.noreply.github.com' },
        ...(sha ? { sha } : {}),
      };
      const res = api(['-X', 'PUT', url(p), '--input', '-'], JSON.stringify(body));
      return { sha: res && res.content && res.content.sha };
    },
  };
}

/**
 * One API write of agent/results.json. The runner is its only writer, so a 409/422 means our sha is
 * stale (e.g. an earlier tick's write the clone has not fetched): look the current sha up and retry.
 */
export function publishResults(store, state, content, message) {
  if (content === state.content) return false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = store.put({ path: RESULTS_PATH, content, message, sha: state.sha });
      state.sha = res.sha || null;
      state.content = content;
      return true;
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      log(`results.json changed on GitHub (attempt ${attempt}), reading its current version`);
      const cur = store.get(RESULTS_PATH);
      state.sha = cur ? cur.sha : null;
    }
  }
  throw new Error('could not write agent/results.json after 3 attempts');
}

function collectFiles(dir) {
  const out = [];
  let budget = MAX_FILES_TEXT;
  const walk = (d, rel) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) { walk(p, r); continue; }
      if (r === '_prompt.md') continue;
      const size = fs.statSync(p).size;
      const f = { name: r, size };
      if (TEXT_EXT.has(path.extname(ent.name).toLowerCase()) && size <= MAX_FILE_TEXT && size <= budget) {
        f.text = fs.readFileSync(p, 'utf8');
        budget -= size;
      }
      out.push(f);
    }
  };
  walk(dir, '');
  return out.slice(0, 20);
}

function runId() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '') + '-' + Math.random().toString(36).slice(2, 6);
}

async function runOne(cfg, item, payload, results) {
  const r = item.ref;
  const worker = item.kind === 'task' ? r.agentWorker : r.worker;
  const withPlan = item.kind === 'task' ? r.agentWithPlan : r.withPlan;
  const prior = runsFor(results, item.kind, r.id).filter(x => x.status === 'done');
  const prompt = buildPrompt(item, { plan: withPlan ? planSnapshot(payload) : null, previous: prior[0] || null });
  const id = runId();
  const cwd = path.join(cfg.runsDir, id);
  fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(path.join(cwd, '_prompt.md'), prompt);
  const startedAt = new Date().toISOString();
  log(`run ${id}: ${item.kind} "${r.name}" on ${worker}`);
  const res = worker === 'ollama'
    ? await runOllama(prompt, { host: cfg.ollamaHost, model: cfg.ollamaModel, timeoutMs: cfg.timeoutMs })
    : await runClaude(prompt, { cwd, model: cfg.claudeModel, timeoutMs: cfg.timeoutMs, bin: cfg.claudeBin });
  if (res.status === 'deferred') {
    fs.rmSync(cwd, { recursive: true, force: true });
    return { deferred: true, worker, message: res.error };
  }
  const run = {
    id, key: item.key, kind: item.kind, refId: r.id, name: r.name,
    ...(item.occurrence ? { occurrence: item.occurrence } : {}),
    worker, model: res.model || null, status: res.status,
    output: (res.output || '').slice(0, MAX_OUTPUT),
    ...(res.error ? { error: res.error } : {}),
    files: worker === 'claude' ? collectFiles(cwd) : [],
    folder: cwd,
    startedAt, finishedAt: new Date().toISOString(),
    ...(res.usage ? { usage: res.usage } : {}),
  };
  log(`run ${id}: ${run.status}${run.error ? ' — ' + run.error : ''}`);
  return { run };
}

export async function tick(cfg, { dryRun = false, push = true, now = new Date(), store = null } = {}) {
  syncRepo(cfg);
  const payload = readJson(path.join(cfg.repoDir, 'data.json'), null);
  if (!payload) { log('no data.json in the data repo yet'); return { ran: 0 }; }
  let results = readJson(path.join(cfg.repoDir, RESULTS_PATH), { version: 1, runs: [] });
  const due = dueWork(payload, results, now);
  if (dryRun) {
    due.forEach(d => log(`due: ${d.kind} "${d.ref.name}" (${d.key})`));
    if (!due.length) log('nothing due');
    return { ran: 0, due };
  }
  const runner = { ...(results.runner || {}) };
  const waiting = { ...(runner.waiting || {}) };
  const blocked = new Set();
  let ran = 0;
  let dirty = false;
  const resultsFile = path.join(cfg.repoDir, RESULTS_PATH);
  const published = {
    sha: headSha(cfg),
    content: fs.existsSync(resultsFile) ? fs.readFileSync(resultsFile, 'utf8') : null,
  };
  const contents = store || ghContents(cfg.dataRepo);
  const save = message => {
    results.runner = {
      ...runner, waiting, host: os.hostname(), lastTickAt: new Date().toISOString(),
      claudeModel: cfg.claudeModel, ollamaModel: cfg.ollamaModel,
    };
    writeResults(cfg, results);
    if (push) publishResults(contents, published, fs.readFileSync(resultsFile, 'utf8'), message);
    dirty = false;
  };
  for (const item of due) {
    if (ran >= cfg.maxRuns) break;
    const worker = item.kind === 'task' ? item.ref.agentWorker : item.ref.worker;
    if (blocked.has(worker)) continue;
    const out = await runOne(cfg, item, payload, results);
    if (out.deferred) {
      // Plan limit or Ollama down: leave the work queued and stop using that worker this tick.
      blocked.add(worker);
      if (!waiting[worker]) { waiting[worker] = { since: new Date().toISOString(), message: out.message }; dirty = true; }
      log(`${worker} unavailable, will retry: ${out.message}`);
      continue;
    }
    delete waiting[worker];
    results = addRun(results, out.run);
    ran++;
    save(`Assistant: ${out.run.status} ${out.run.kind} "${out.run.name}"`);
  }
  const heartbeatDue = Date.now() - (Date.parse(runner.lastTickAt || 0) || 0) > HEARTBEAT_MIN * 60000;
  if (dirty || (ran === 0 && heartbeatDue)) save('Assistant runner heartbeat');
  log(due.length ? `ran ${ran} of ${due.length} due` : 'nothing due');
  return { ran, due };
}

function status(cfg) {
  const results = readJson(path.join(cfg.repoDir, RESULTS_PATH), { runs: [] });
  console.log(JSON.stringify(results.runner || {}, null, 2));
  (results.runs || []).slice(0, 10).forEach(r => console.log(`${r.finishedAt}  ${r.status.padEnd(6)}  ${r.kind.padEnd(6)}  ${r.worker.padEnd(6)}  ${r.name}`));
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const cfg = config();
  if (args.has('--status')) { status(cfg); return; }
  if (!/^[^/\s]+\/[^/\s]+$/.test(cfg.dataRepo)) {
    throw new Error('TB_DATA_REPO is not set to owner/repo. Put TB_DATA_REPO=<owner>/task-brain-data in ~/.config/task-brain-agent/env');
  }
  const release = acquireLock(cfg);
  if (!release) { log('another tick is still running'); return; }
  try {
    await tick(cfg, { dryRun: args.has('--dry-run'), push: !args.has('--no-push') });
  } finally {
    release();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { log('runner failed:', e.message || e); process.exitCode = 1; });
}
