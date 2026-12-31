import { todayYmd } from './time.js';
import { deps } from './deps.js';
export {
  CAL_DAY_START, CAL_DAY_END, CAL_SNAP, CAL_MIN_DURATION, DEFAULT_DURATION, HOUR_H, VIEW_HOUR_START,
  VIEW_HOUR_END, VIEW_HOURS, YEAR_DAYS, FAST_DAYS, RESTORE_DAYS, SPRINT_DAYS, CYCLE_DAYS, DEEP_REST_DAYS,
  VACATION_DAYS, WEEK_HOUR_START, WEEK_HOUR_END, SLOT_MINUTES, DAY_START_MIN, DAY_END_MIN, VISIBLE_MINUTES,
  WEEK_COL_H, VIEW_SCROLL_TOP, pad2, formatYmd, dayLabel, parseYmd, addDaysLocal, mondayOnOrBefore, formatClock,
  hoursBetween, snapMin, clampVisibleMin, WEEKDAY_SHORT, MONTH_SHORT_WS, parseHHMM, formatHHMM,
  snapCalMins, clampCalStart, todayYmd,
} from './time.js';
export {
  defaultYearStartMonday, clampDay, weekdayOfDay, weekdayTarget, snapToWeekday, seedYearRhythm,
  newHourLogId, normalizeHourLogs, defaultWorkSchedule, clampHour, clampWeekdayIdx, normalizeSeasonSpec,
  normalizeWorkSchedule, workWindowFromMonth, seasonSpec, hourLabel, monthsLabel, workWindowLabel,
  workWindowRuleText, seasonalWorkShadeRange, statsBuckets, mondayOfWeek, dateForDay, normalizeRhythm,
  rhythmWithHours, paintYear, dayIndexToday,
} from './year-rhythm.js';
export {
  normalizeTask, newTask, isTopLevelTask, childTasksOf, taskElapsedMs, formatTracked, anyTimerRunning,
  ensureTimerTick, refreshRunningTimers, setHideDone, setTaskDone, toggleTaskDone, startTaskTimer,
  pauseTaskTimer, stopTaskTimer, chipControlsHTML,
} from './tasks.js';

// Shared mutable app state
export const state = {
  tasks: [],
  /** Loose notes (js/notes.js). */
  notes: [],
  groups: [],
  groupCounter: 0,
  /** Organize: the task picked to sort next, the one open for editing, and the tab to go back to after. */
  planPickId: null,
  planEditId: null,
  planEditBack: null,
  /** Act: the item whose details are open, in Needs you and on the board. */
  needsOpenId: null,
  boardOpenId: null,
  dashActivityFilter: 'all',
  dashEditId: null,
  customDomains: [],
  collapsedDomains: null,
  schedule: [],
  dragSrc: null,
  yearRhythm: null,
  yearHourLogs: [],
  yearCalendarView: 'year',
  yearWeekMonday: 0,
  yearFocusMonday: null,
  /** Plan → Week: a day of the work or rest period on screen (js/year-period.js). */
  yearFocusDate: null,
  activityRules: [],
  blockSkips: [],
  ruleOffer: null,
  yearMonthCursor: { year: new Date().getFullYear(), month: new Date().getMonth() },
  yearOverviewYear: null,
  yearSelectedLogId: null,
  yearHourDrag: null,
  dashDragId: null,
  calPointer: null,
  dashCalDate: null,
  hideDone: false,
  timerTickId: null,
  customProjects: [],
  projects: [],
  skills: [],
  dayCalScrolledOnce: false,
  yearWeekScrolledOnce: false,
  dashMobileScreen: 'day', // 'day' | 'board' — mobile dashboard split
  yearMobileDay: 0, // 0–6 offset within current week (mobile week day picker)
  ghPushTimer: null,
  fileSha: null,
  ghSaving: false,
  /** boot: waiting for first pull; ready: may auto-push; blocked: pull failed; local: no GitHub */
  syncGate: 'boot',
  lastSyncAt: null,
  tombstones: [],
  settingsUpdatedAt: null,
  editGen: 0,
  imports: [],
  domainColors: {},
  errands: [],
  /** Develop (js/develop.js), data v17. */
  developReflections: [],
  developHypotheses: [],
  developResponses: [],
  developChecks: [],
  developSettings: null,
  /** agent/results.json from the data repo: read-only here, the desktop runner writes it. */
  agentResults: null,
  // dojo/progress.json as last read (js/dojo.js); never saved into data.json.
  dojoProgress: null,
  errandEditId: null,
};

export const BUILTIN_PROJECTS = [
  { id: 'swing-shuffle', label: 'Swing&Shuffle' },
  { id: 'alfa', label: 'ALFA' },
  { id: 'dorst', label: 'Dorst' },
  { id: 'personal', label: 'Personal' },
];
export const PROJECT_PALETTE = ['#7F77DD', '#D4537E', '#5B8DEF', '#C17A3A', '#2A9D8F', '#E76F51', '#9B59B6', '#16A085'];
export const LANES = [
  { id: 'research', label: 'Research / Plan' },
  { id: 'communicate', label: 'Communicate' },
  { id: 'act', label: 'Act' },
  { id: 'learn', label: 'Learn' },
];

export const BUFFERS = [
  { icon: '☕', label: 'Coffee break', energy: 'up' },
  { icon: '🚶', label: 'Short walk', energy: 'up' },
  { icon: '📓', label: 'Journal 5 min', energy: 'neutral' },
  { icon: '🧘', label: 'Breathe / reset', energy: 'down' },
  { icon: '🎧', label: 'Music break', energy: 'up' },
  { icon: '💧', label: 'Water + stretch', energy: 'neutral' },
  { icon: '👀', label: 'Eyes off screen', energy: 'neutral' },
];

export function allProjects() {
  return BUILTIN_PROJECTS.concat(state.customProjects);
}
export function isBuiltinProject(id) {
  return BUILTIN_PROJECTS.some(p => p.id === id);
}
/** 12 hex chars: two devices creating records offline should never collide. */
export function uid() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 8);
}

export function normalizeCustomProjects(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(BUILTIN_PROJECTS.map(p => p.id));
  const out = [];
  list.forEach((p, i) => {
    if (!p || typeof p !== 'object') return;
    let id = String(p.id || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    const label = String(p.label || p.name || '').trim();
    if (!id || !label || seen.has(id)) return;
    seen.add(id);
    const color = String(p.color || PROJECT_PALETTE[i % PROJECT_PALETTE.length]);
    const domain = p.domain || (Array.isArray(p.domains) && p.domains[0]) || 'Personal';
    const domains = Array.isArray(p.domains) && p.domains.length ? p.domains : [domain];
    out.push({ id, label, color, domain, domains, ...(p.updatedAt ? { updatedAt: p.updatedAt } : {}) });
  });
  return out;
}
export function slugProjectId(label) {
  let base = String(label || '').trim().toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'project';
  let id = base;
  let n = 2;
  const taken = new Set(allProjects().map(p => p.id));
  while (taken.has(id)) { id = base + '-' + n; n++; }
  return id;
}
export function addCustomProject() {
  const inp = document.getElementById('new-project-input');
  const label = (inp && inp.value || '').trim();
  if (!label) {
    if (inp) { inp.focus(); inp.placeholder = 'Name required…'; }
    return;
  }
  const id = slugProjectId(label);
  const color = PROJECT_PALETTE[state.customProjects.length % PROJECT_PALETTE.length];
  state.customProjects.push({ id, label, color, domain: 'Personal', domains: ['Personal'] });
  if (!Array.isArray(state.projects)) state.projects = [];
  if (!state.projects.some(p => p.id === id)) {
    state.projects.push({ id, name: label, domain: 'Personal', domains: ['Personal'], objective: '', deadline: null, status: 'active', people: [], links: [], color });
  }
  if (inp) { inp.value = '';
    inp.placeholder = 'New project…'; }
  deps.save();
  deps.switchPhase('dashboard');
  deps.renderDashboard();
  const col = document.querySelector(`.project-col[data-project="${ CSS.escape(id) }"]`);
  if (col) col.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
}
export function projectClass(project) {
  if (!project) return 'proj-none';
  if (isBuiltinProject(project)) return 'proj-' + project;
  return 'proj-custom';
}
export function projectCssVars(project) {
  if (!project || isBuiltinProject(project)) return '';
  const p = state.customProjects.find(x => x.id === project);
  if (!p || !p.color) return '';
  return `--pc:${ esc(p.color) };`;
}
export function projectColStyleAttr(project) {
  const vars = projectCssVars(project);
  return vars ? ` style="${ vars }"` : '';
}

export function esc(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
export function ensureDashCalDate() {
  if (!state.dashCalDate) state.dashCalDate = todayYmd();
  return state.dashCalDate;
}
