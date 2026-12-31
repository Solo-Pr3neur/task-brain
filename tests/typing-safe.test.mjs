import { test } from 'node:test';
import assert from 'node:assert/strict';

const listeners = {};
globalThis.document = {
  activeElement: null, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener: (t, fn) => { listeners[t] = fn; },
};
const { renderWhenIdle } = await import('../js/idle-render.js');
const { state, normalizeTask } = await import('../js/state.js');
const { deps } = await import('../js/deps.js');
const plan = await import('../js/plan.js');
const agentUi = await import('../js/agent-ui.js');

test('a background redraw waits until the text field is left, and runs once', async () => {
  let n = 0;
  renderWhenIdle('a', () => { n++; });
  assert.equal(n, 1, 'nobody types: at once');
  document.activeElement = { closest: () => true, matches: () => true };
  renderWhenIdle('a', () => { n++; });
  renderWhenIdle('a', () => { n++; });
  assert.equal(n, 1, 'typing: held back');
  document.activeElement = null;
  listeners.focusout();
  await new Promise(r => setTimeout(r, 450));
  assert.equal(n, 2, 'one redraw for both');
});

test('the card on Organize stays on its task when a sync adds another one first', () => {
  deps.save = () => {};
  const t = id => normalizeTask({ id, name: id, triaged: false });
  state.tasks = [t('one'), t('two')];
  plan.planPickTask('two');
  assert.equal(plan.currentPlanTask().id, 'two');
  state.tasks = [t('zero'), t('one'), t('two')];
  assert.equal(plan.currentPlanTask().id, 'two');
  state.tasks = [t('zero')];
  assert.equal(plan.currentPlanTask().id, 'zero', 'gone: the first to sort');
});

test('the assistant of a task can be switched, unknown ones are ignored', () => {
  deps.renderDashboard = () => {};
  state.tasks = [normalizeTask({ id: 'x', name: 'x', assignee: 'ai', agentWorker: 'ollama' })];
  agentUi.agentSetWorker('x', 'claude');
  assert.equal(state.tasks[0].agentWorker, 'claude');
  agentUi.agentSetWorker('x', 'nope');
  assert.equal(state.tasks[0].agentWorker, 'claude');
  assert.equal(state.tasks[0].agentRerunAt, null, 'switching alone does not start a run');
});

test('saving the full card keeps the exact time when day and window did not change', async () => {
  const { commitSchedule } = await import('../js/plan-card.js');
  const { intervalForTask } = await import('../js/blocks.js');
  const t = normalizeTask({ id: 's', name: 's', date: '2026-10-07', start: '09:40', duration: 30 });
  state.tasks = [t];
  const fields = { 'plan-ymd': { value: t.date }, 'plan-interval': { value: intervalForTask(t) } };
  const before = document.getElementById;
  document.getElementById = id => fields[id] || null;
  commitSchedule(t);
  document.getElementById = before;
  assert.equal(t.start, '09:40');
});

test('an open board row shows its note under it, escaped', async () => {
  const { boardRowHTML } = await import('../js/project-board.js');
  const t = normalizeTask({ id: 'r', name: 'r', domain: 'Personal', note: '<b>note</b>' });
  state.tasks = [t];
  state.boardOpenId = null;
  assert.ok(!boardRowHTML(t).includes('task-details'));
  state.boardOpenId = 'r';
  const html = boardRowHTML(t);
  assert.ok(html.includes('aria-expanded="true"') && html.includes('&lt;b&gt;note&lt;/b&gt;') && !html.includes('<b>note'));
  state.boardOpenId = null;
});
