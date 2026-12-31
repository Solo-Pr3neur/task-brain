import {
  state, normalizeTask, normalizeRhythm, normalizeHourLogs,
  normalizeCustomProjects, normalizeWorkSchedule, seedYearRhythm, emptyYearRhythm, rhythmWithHours,
} from './state.js';
import { ensureProjectsMigrated } from './projects.js';
import { normalizeGroups } from './groups.js';
import { normalizeDayBlocks, normalizeActivityRules, rollOpenTasksForward } from './blocks.js';
import { mergeSameNameDomains, normalizeCustomDomains, normalizeDomainColors } from './domains.js';
import { deps } from './deps.js';
import { stampChanges, markClean, pruneTombstones, setDirty } from './merge.js';
import { normalizeErrands } from './agent-core.js';
import { applyDevelopPayload } from './develop.js';
import { normalizeNotes } from './notes.js';
import { DATA_VERSION, upgradePayload, defaultDomains } from './upgrade.js';

export function save() {
  const changed = stampChanges(getPersistPayload());
  try { localStorage.setItem('dayplanner_v3', JSON.stringify(getPersistPayload())); } catch (e) {}
  if (changed) {
    // A push in flight compares this counter to know whether newer edits arrived while it ran.
    state.editGen = (state.editGen || 0) + 1;
    // Whether or not sync is connected yet: edits made offline must merge, not be replaced, on the first pull.
    setDirty(true);
    deps.planChanged();
  }
  // Only auto-push after a successful boot pull (or confirmed empty remote).
  // Prevents one device's localStorage from overwriting the shared data.json.
  if (deps.ghConnected && deps.ghConnected() && state.syncGate === 'ready') {
    clearTimeout(state.ghPushTimer);
    state.ghPushTimer = setTimeout(() => deps.ghPush({ quiet: true }), 1800);
  }
}

export function getPersistPayload() {
  return {
    // v18: tasks carry createdAt and outcome.length (both optional; normalizeTask fills absent as unknown).
    // v19: notes, loose texts with an optional project (absent = none).
    // v20: domains are the user's own list (customDomains, js/upgrade.js).
    version: DATA_VERSION,
    updatedAt: new Date().toISOString(),
    settingsUpdatedAt: state.settingsUpdatedAt || null,
    tombstones: state.tombstones || [],
    tasks: state.tasks,
    notes: state.notes || [],
    groups: state.groups,
    groupCounter: state.groupCounter,
    schedule: state.schedule,
    yearRhythm: rhythmWithHours(),
    yearHourLogs: state.yearHourLogs,
    customProjects: state.customProjects,
    projects: state.projects || [],
    skills: state.skills || [],
    customDomains: state.customDomains || [],
    collapsedDomains: state.collapsedDomains,
    activityRules: state.activityRules || [],
    blockSkips: state.blockSkips || [],
    imports: state.imports || [],
    domainColors: state.domainColors || {},
    errands: state.errands || [],
    developReflections: state.developReflections || [],
    developHypotheses: state.developHypotheses || [],
    developResponses: state.developResponses || [],
    developChecks: state.developChecks || [],
    developSettings: state.developSettings || null,
  };
}

export function applyPersistPayload(raw) {
  if (!raw || typeof raw !== 'object') return;
  const d = upgradePayload(raw);
  // v3 → v4: ensure status/reviewAt/domain on tasks (normalizeTask handles defaults)
  state.tasks = (d.tasks || []).map(normalizeTask);
  // v18 → v19: notes (js/notes.js); absent = none.
  state.notes = normalizeNotes(d.notes);
  state.groups = normalizeGroups(d.groups);
  state.groupCounter = d.groupCounter || 0;
  state.schedule = d.schedule || [];
  state.yearRhythm = normalizeRhythm(d.yearRhythm);
  state.yearHourLogs = normalizeHourLogs(
    d.yearHourLogs || (d.yearRhythm && d.yearRhythm.hourLogs) || []
  );
  state.customProjects = normalizeCustomProjects(d.customProjects);
  state.projects = Array.isArray(d.projects) ? d.projects : [];
  state.skills = Array.isArray(d.skills) ? d.skills : [];
  state.customDomains = normalizeCustomDomains(d.customDomains);
  state.domainColors = normalizeDomainColors(d.domainColors);
  state.collapsedDomains = Array.isArray(d.collapsedDomains) ? d.collapsedDomains : null;
  if (!state.yearRhythm) state.yearRhythm = seedYearRhythm();
  state.yearRhythm.workSchedule = normalizeWorkSchedule(state.yearRhythm.workSchedule);
  state.yearRhythm.dayBlocks = normalizeDayBlocks(state.yearRhythm.dayBlocks || d.dayBlocks);
  state.activityRules = normalizeActivityRules(d.activityRules);
  state.blockSkips = Array.isArray(d.blockSkips) ? d.blockSkips : [];
  state.imports = Array.isArray(d.imports) ? d.imports : [];
  // v16 → v17: Develop as a diagnostic (js/develop.js): developReflections / developHypotheses /
  // developResponses / developChecks and developSettings. Absent = empty, default settings.
  applyDevelopPayload(d);
  // v15 → v16: tasks gain `slipHandled`, the last missed day already decided on (absent = none).
  // v14 → v15: tasks gain `blockedBy` (ids it waits on) and `outcome` ({ result, note }); absent = none.
  // v13 → v14: tasks gain `deferred`, the days they were deferred away from (absent = none).
  // v12 → v13: tasks gain doneAt / doneChangedAt (normalizeTask: absent = unknown; merge treats a
  // done copy as the winner over an open one when neither has doneChangedAt).
  // v11 → v12: errands (recurring assistant briefs; absent = none), and tasks gain agentWorker /
  // agentWithPlan / agentRerunAt / agentFeedback (normalizeTask: absent = Claude, no plan, first run).
  state.errands = normalizeErrands(d.errands);
  // v10 → v11: tasks gain assignee ('me' | 'person' | 'ai') and delegateTo (normalizeTask: absent = me).
  // v9 → v10: day blocks gain domain/projectId/repeat/workDaysOnly/allDay (normalizeDayBlocks
  // defaults: weekly, work days only, no domain — the v9 behavior) and domainColors.
  // v8 → v9: per-record updatedAt + tombstones for merging two devices (absent = never stamped)
  state.tombstones = pruneTombstones(d.tombstones);
  state.settingsUpdatedAt = d.settingsUpdatedAt || null;
  ensureProjectsMigrated();
  // Baseline first, so the roll-forward below counts as a local edit: it gets stamped and pushed,
  // and a later pull merges it (with its missed dates) instead of replacing it.
  markClean(getPersistPayload());
  mergeSameNameDomains();
  rollOpenTasksForward();
  if (stampChanges(getPersistPayload())) {
    state.editGen = (state.editGen || 0) + 1;
    // Whether or not sync is connected yet: edits made offline must merge, not be replaced, on the first pull.
    setDirty(true);
  }
}

/** @returns {boolean} true when this device had no plan yet */
export function load() {
  let isNew = false;
  try {
    const read = key => JSON.parse(localStorage.getItem(key) || 'null');
    const d = read('dayplanner_v3') || read('dayplanner_v2');
    if (d) applyPersistPayload(d);
    else { startEmpty(); isNew = true; }
  } catch (e) { startEmpty(); }
  if (!state.yearRhythm) state.yearRhythm = seedYearRhythm();
  state.yearRhythm.workSchedule = normalizeWorkSchedule(state.yearRhythm.workSchedule);
  return isNew;
}

function startEmpty() {
  state.yearRhythm = emptyYearRhythm();
  state.customDomains = defaultDomains();
  state.yearHourLogs = [];
  state.customProjects = [];
}
