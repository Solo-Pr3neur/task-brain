import { foldNightOn, renderDayCalendar } from './day-calendar.js';
import { formatYmd, state, DEFAULT_DURATION, ensureDashCalDate } from './state.js';
import { deps } from './deps.js';
import { renderNextUp, renderDelegatedPanel } from './next-up.js';
import { renderErrandsPanel } from './agent-ui.js';
import { renderNeedsYou } from './needs-you.js';
export { takeBackTask } from './next-up.js';
export * from './dashboard-drag.js';
export * from './dashboard-edit.js';
export {
  foldNightOn, toggleFoldNight, minsToY, yToMins, spanToH, applyCalBlockStyle, shiftDashDay,
  renderDayCalendar,
} from './day-calendar.js';
export {
  chipHTML, boardRowHTML, dashRowClick, boardRowKey, setDashActivityFilter, taskDomain, toggleDomainChip, newDomainKey,
  toggleAddDomain, renderProjectBoard, boardLaterToggle, dropOnDomainStack, toggleDomainCol, expandAllDomains,
  collapseAllDomains, addDomainFromForm, dropOnDomainLane,
} from './project-board.js';

const DAY_OFFSET = { monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6 };
const SLOT_START = { morning: 9 * 60, afternoon: 13 * 60, evening: 18 * 60 };
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/** Importance (the old L / N / O field), as written on tags and in Organize. */
export const IMPORTANCE_LABEL = { L: 'Leverage', N: 'Neutral', O: 'Overhead' };

export function weekLnoStats() {
  const mon = (() => {
    const d = new Date();
    const day = d.getDay();
    const back = day === 0 ? 6 : day - 1;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back);
  })();
  const dates = [];
  for (let i = 0; i < 7; i++) {
    const x = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
    dates.push(formatYmd(x));
  }
  let total = 0, lMins = 0;
  state.tasks.forEach(t => {
    if (!t.date || !t.start || !dates.includes(t.date)) return;
    if (t.status === 'someday') return;
    const dur = t.duration || DEFAULT_DURATION;
    total += dur;
    if (t.lno === 'L') lMins += dur;
  });
  const pct = total ? Math.round((lMins / total) * 100) : 0;
  return { total, lMins, pct };
}

/** Phone: one row of tabs, Day · Domains · Needs you (the last two are the board's two views). */
export function setDashMobileScreen(screen) {
  if (screen === 'domains' || screen === 'needs') {
    state.boardView = screen;
    screen = 'board';
  }
  state.dashMobileScreen = screen === 'board' ? 'board' : 'day';
  document.body.classList.toggle('dash-show-board', state.dashMobileScreen === 'board');
  document.body.classList.toggle('dash-show-day', state.dashMobileScreen !== 'board');
  renderNeedsYou();
}

if (typeof window !== 'undefined') {
  // Folded rows are sized to the panel, so a new window size needs a new layout.
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (!foldNightOn()) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (document.getElementById('phase-dashboard')?.classList.contains('active')) renderDayCalendar();
    }, 150);
  });
}

export function renderDashboard() {
  ensureDashCalDate();
  setDashMobileScreen(state.dashMobileScreen || 'day');
  deps.renderDayCalendar();
  deps.renderProjectBoard();
  if (typeof window.renderSomedayPanel === 'function') {
    window.renderSomedayPanel(document.getElementById('someday-panel'));
  }
  renderNextUp();
  renderDelegatedPanel();
  renderErrandsPanel();
  renderNeedsYou();
}
