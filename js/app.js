// First, so errors raised while the other modules load are kept for a bug report.
import { initBugReport } from './bug-report.js';
import { state, addCustomProject, ensureTimerTick, setHideDone, toggleTaskDone, startTaskTimer, pauseTaskTimer, stopTaskTimer } from './state.js';
import { save, load } from './storage.js';
import {
  ghConnect, ghPull, ghPush, ghDisconnect, toggleSyncPanel, refreshSyncForm, ghConnected, bindLogoSync, bootSync,
} from './sync.js';
import * as plan from './plan.js';
import * as year from './year.js';
import * as dashboard from './dashboard.js';
import { render, switchPhase, clearAll } from './ui.js';
import { deps } from './deps.js';
import { registerActions } from './actions.js';
import { ensureProjectsMigrated, mergeProjects } from './projects.js';
import { applyGroupSchedule, ensureGroups } from './groups.js';
import {
  ensureSkills, onTaskDoneMaybeLearn, removeSkill,
  ensureWeeklyLearnBlock,
} from './skills.js';
import {
  renderSomedayPanel, somedayDelegate, somedayConvert, somedayDelete, somedayDefer,
  renderSlippedPanel, slippedToSomeday,
} from './someday.js';
import { state as appState } from './state.js';
import { deriveActivityRules } from './blocks.js';
import { markClean } from './merge.js';
import { getPersistPayload } from './storage.js';
import { startNextUpTicker } from './next-up.js';
import * as agentUi from './agent-ui.js';
import * as defer from './defer.js';
import { planRecovery, skipRecovery } from './recovery.js';
import * as outcome from './outcome.js';
import * as dojo from './dojo.js';
import { openDelegatedPanel, setBoardView, needsToggle, needsEdit } from './needs-you.js';
import * as develop from './develop.js';
import { applyTheme, cycleTheme } from './theme.js';
import * as copy from './copy.js';
import * as notes from './notes.js';
import * as start from './start.js';
import { bootBox } from './box-sync.js';
import * as boxUi from './box-ui.js';

deps.save = save;
deps.render = render;
deps.switchPhase = switchPhase;
deps.renderDashboard = dashboard.renderDashboard;
deps.renderYear = year.renderYear;
deps.ensureYearWeekMonday = year.ensureYearWeekMonday;
deps.renderDayCalendar = dashboard.renderDayCalendar;
deps.renderProjectBoard = dashboard.renderProjectBoard;
deps.ghConnected = ghConnected;
deps.ghPush = ghPush;
deps.weekLnoStats = dashboard.weekLnoStats;
deps.renderDevelop = develop.renderDevelop;
deps.afterPush = () => dojo.exportDojoOrders();
deps.dojoOwnsReviews = dojo.dojoOwnsReviews;
deps.refreshDojoProgress = dojo.refreshDojoProgress;
deps.openData = () => { toggleSyncPanel(true); document.getElementById('sync-panel')?.scrollIntoView({ block: 'start' }); };

// Late-bound hooks that state.js, dashboard.js and dashboard-edit.js look up on window to avoid import
// cycles. They are called from code, never from markup.
window.deps = deps;
window.deriveActivityRules = deriveActivityRules;
window.onTaskDoneMaybeOutcome = t => {
  if (develop.onReflectionTaskDone(t)) return;
  if (outcome.needsOutcome(t)) outcome.openOutcome(t.id);
};
window.onTaskDoneMaybeLearn = onTaskDoneMaybeLearn;
window.renderSomedayPanel = renderSomedayPanel;

// Everything markup can ask for (data-click="name" and friends, see actions.js).
registerActions(plan, year, dashboard, agentUi, defer, outcome, develop, copy, notes, boxUi, start, {
  openData: () => deps.openData(),
  cycleTheme, needsToggle, needsEdit, openDelegatedPanel, setBoardView, planRecovery, skipRecovery,
  switchPhase,
  clearAll,
  render,
  addCustomProject,
  addDomainFromForm: dashboard.addDomainFromForm,
  toggleDomainCol: dashboard.toggleDomainCol,
  expandAllDomains: dashboard.expandAllDomains,
  collapseAllDomains: dashboard.collapseAllDomains,
  setHideDone,
  toggleTaskDone,
  startTaskTimer,
  pauseTaskTimer,
  stopTaskTimer,
  ghConnect,
  ghPull,
  ghPush: () => { clearTimeout(state.ghPushTimer); return ghPush({ quiet: false }); },
  ghDisconnect,
  toggleSyncPanel,
  removeSkill,
  somedayDelegate,
  somedayConvert,
  somedayDelete,
  somedayDefer,
  renderSlippedPanel,
  slippedToSomeday,
  applyGroupSchedule: (id) => { applyGroupSchedule(id); save(); plan.renderPlan(); },
  mergeProjects,
  save,
  // legacy phase names
  renderTriage: plan.renderPlan,
  renderOrganize: plan.renderPlan,
  renderSchedule: () => {},
});

applyTheme();
bindLogoSync();

const isNewPlan = load();
ensureProjectsMigrated();
ensureGroups();
ensureSkills();
year.ensureYearWeekMonday();
// Defaults created above (seed rhythm, default blocks, built-in projects) are not edits: on a new
// device they must never be stamped, or a merge could put them over the real year rhythm.
markClean(getPersistPayload());
ensureTimerTick();
startNextUpTicker();
agentUi.loadCachedAgentResults();
dojo.loadCachedDojoProgress();
agentUi.startAgentResultsTicker();
switchPhase('plan');
refreshSyncForm();
boxUi.initBoxUi();
initBugReport();
start.maybeStart(isNewPlan);

// Pull remote BEFORE learn-block seeding / auto-push, so phone and desktop share one source of truth.
Promise.allSettled([bootSync(), bootBox()]).then(() => {
  (appState.skills || []).filter(s => s.quadrant === 'schedule').forEach(ensureWeeklyLearnBlock);
  const reflection = develop.ensureReflectionTask();
  // Each open training gets this week's Learn blocks (dojo/orders.json follows after the save).
  if (develop.ensureTrainBlocks() || reflection) save();
  dojo.refreshDojoProgress(true);
  agentUi.refreshAgentResults(true);
});
