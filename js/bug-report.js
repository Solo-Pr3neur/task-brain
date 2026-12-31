// "Report a problem": an email with the details filled in, the same text to copy, or a public GitHub issue.
// Nothing leaves the page by itself: the reporter sees the text and sends it. Only the view, app version,
// site, browser, viewport and the last few error messages (redacted) are filled in. Nothing from data.json, ever.
//
// The `goblin` label in the GitHub link is applied only when the reporter has triage rights on the repo (the
// owner). For anyone else GitHub drops it, so a stranger's report never reaches the pr-goblin runner.

export const REPORT_EMAIL = 'shijin@anastasov.eu';
export const REPORT_REPO = 'Solo-Pr3neur/task-brain';
export const REPORT_LABEL = 'goblin';

const MAX_ERRORS = 8;
const MAX_ERROR_LEN = 300;
// GitHub refuses very long new-issue URLs; stay well under its limit.
const MAX_BODY_LEN = 5000;

const recent = [];

/** One line, short, and with anything that could identify the user or their data repo taken out. */
export function redact(text) {
  return String(text)
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,})/g, '[token]')
    // The recovery code of encrypted sync, and the keys made from it.
    .replace(/\b(?:[0-9A-Z]{5}[-\s]?){5}[0-9A-Z]{5}\b/gi, '[code]')
    .replace(/\b[0-9a-f]{64}\b/gi, '[key]')
    .replace(/\b(Bearer|token)\s+[A-Za-z0-9._\-]{8,}/gi, '$1 [token]')
    .replace(/(api\.github\.com\/repos|github\.com|raw\.githubusercontent\.com)\/[^/\s"')]+\/[^/\s"')]+/gi, '$1/<owner>/<repo>')
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, '$1')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/`/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_ERROR_LEN);
}

export function recordError(...parts) {
  const msg = redact(parts.map(p => (p instanceof Error ? `${p.name}: ${p.message}` : typeof p === 'string' ? p : safeJson(p))).join(' '));
  if (!msg) return;
  if (recent.length && recent[recent.length - 1].msg === msg) { recent[recent.length - 1].n++; return; }
  recent.push({ at: new Date().toISOString().slice(11, 19), msg, n: 1 });
  if (recent.length > MAX_ERRORS) recent.shift();
}

export function recentErrors() { return recent.map(e => ({ ...e })); }

function safeJson(v) {
  try { return JSON.stringify(v); } catch { return String(v); }
}

/** The new-issue URL for a report. `ctx` is plain data so this can be tested without a browser. */
export function buildReportUrl(ctx) {
  const view = ctx.view || 'unknown view';
  const errors = ctx.errors || [];
  const lines = [
    '**What happened**', '', '',
    '**What I expected**', '', '',
    '**Steps to reproduce**', '1. ', '',
    '---',
    '_Added by the app. This repo is public: check this holds nothing private before submitting._',
    '',
    `- View: ${view}`,
    `- App version: ${ctx.version || 'unknown'}`,
    `- Site: ${ctx.site || 'unknown'}`,
    `- Browser: ${ctx.userAgent || 'unknown'}`,
    `- Viewport: ${ctx.viewport || 'unknown'}`,
    `- Recent errors: ${errors.length ? '' : 'none'}`,
  ];
  if (errors.length) {
    lines.push('```text');
    for (const e of errors) lines.push(`${e.at} ${e.msg}${e.n > 1 ? ` (×${e.n})` : ''}`);
    lines.push('```');
  }
  let body = lines.join('\n');
  if (body.length > MAX_BODY_LEN) body = body.slice(0, MAX_BODY_LEN - 4) + '\n```';
  const params = new URLSearchParams({ title: `[${view}] `, body, labels: ctx.label ?? REPORT_LABEL });
  return `https://github.com/${ctx.repo || REPORT_REPO}/issues/new?${params}`;
}

/** The same report as plain text, for an email or the clipboard. */
export function buildReportText(ctx, maxErrors = MAX_ERRORS) {
  const errors = (ctx.errors || []).slice(maxErrors ? -maxErrors : Infinity);
  return ['What happened:', '', '', 'What I expected:', '', '', '---', 'Added by the app:',
    `View: ${ctx.view || 'unknown view'}`,
    `App version: ${ctx.version || 'unknown'}`,
    `Site: ${ctx.site || 'unknown'}`,
    `Browser: ${ctx.userAgent || 'unknown'}`,
    `Viewport: ${ctx.viewport || 'unknown'}`,
    `Recent errors: ${errors.length ? '' : 'none'}`.trim(),
    ...errors.map(e => `${e.at} ${e.msg}${e.n > 1 ? ` (×${e.n})` : ''}`),
  ].join('\n');
}

/** Some mail apps cut or ignore long links, so the oldest errors go first; "Copy report" has them all. */
const MAX_MAILTO_LEN = 1900;
export function buildMailto(ctx) {
  const subject = encodeURIComponent(`Shijin: ${ctx.view || 'problem'}`);
  const link = n => `mailto:${REPORT_EMAIL}?subject=${subject}&body=${encodeURIComponent(buildReportText(ctx, n).replace(/\n/g, '\r\n'))}`;
  for (let n = Math.min(MAX_ERRORS, (ctx.errors || []).length); n > 0; n--) {
    if (link(n).length <= MAX_MAILTO_LEN) return link(n);
  }
  return link(0).replace(encodeURIComponent('Recent errors: none'), encodeURIComponent((ctx.errors || []).length ? 'Recent errors: see "Copy report"' : 'Recent errors: none'));
}

function currentView() {
  const tab = document.querySelector('.phase-tab.active');
  const parts = [tab ? tab.textContent.replace(/[^\p{L}\p{N} ]/gu, '').trim() : ''];
  const panel = document.querySelector('.phase.active');
  const sub = panel?.querySelector('.dash-m-tab.active, .year-view-toggle .btn.active');
  if (sub && sub.offsetParent !== null) parts.push(sub.textContent.trim());
  return parts.filter(Boolean).join(' › ');
}

function appVersion() {
  const src = document.querySelector('script[src*="js/app.js"]')?.getAttribute('src') || '';
  return new URLSearchParams(src.split('?')[1] || '').get('v') || '';
}

function currentContext() {
  const dpr = window.devicePixelRatio || 1;
  const touch = navigator.maxTouchPoints > 0 ? ', touch' : '';
  return {
    view: currentView(),
    version: appVersion(),
    site: location.host || location.protocol,
    userAgent: navigator.userAgent,
    viewport: `${window.innerWidth}×${window.innerHeight} @${Math.round(dpr * 100) / 100}x${touch}`,
    errors: recentErrors(),
  };
}

function captureErrors() {
  window.addEventListener('error', e => recordError(e.error || e.message || 'error'));
  window.addEventListener('unhandledrejection', e => recordError('Unhandled rejection:', e.reason ?? ''));
  const original = console.error.bind(console);
  console.error = (...args) => { try { recordError(...args); } catch { /* never break logging */ } original(...args); };
}

// Installed on import: app.js imports this module first, so errors from the modules after it are kept too.
if (typeof window !== 'undefined' && typeof document !== 'undefined') captureErrors();

/** Fill the report box with the view and errors as they are when it opens. Call once the page is up. */
export function initBugReport() {
  const box = document.getElementById('report-box');
  if (!box) return;
  const el = id => document.getElementById(id);
  let ctx = null;
  const msg = text => { el('report-msg').textContent = text; };
  box.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open') return;
    ctx = currentContext();
    el('report-email').href = buildMailto(ctx);
    el('report-github').href = buildReportUrl(ctx);
    msg('');
  });
  el('report-email').addEventListener('click', () => msg('No mail app opened? Copy the report and send it yourself.'));
  el('report-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(buildReportText(ctx || currentContext()));
      msg(`Copied. Paste it into a mail to ${REPORT_EMAIL} and add what happened.`);
    } catch { msg('Copying was blocked by the browser. Use the email button instead.'); }
  });
}
