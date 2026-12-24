/** Clock and calendar-date helpers, and the constants of the hour grids. No app state. */

export const CAL_DAY_START = 0;
export const CAL_DAY_END = 24 * 60;
export const CAL_SNAP = 15;
export const CAL_MIN_DURATION = 15;
export const DEFAULT_DURATION = 30;
export const HOUR_H = 36;
export const VIEW_HOUR_START = 6;
export const VIEW_HOUR_END = 22;
export const VIEW_HOURS = VIEW_HOUR_END - VIEW_HOUR_START;

export const YEAR_DAYS = 364;
export const FAST_DAYS = 5;
export const RESTORE_DAYS = 2;
export const SPRINT_DAYS = 14;
export const CYCLE_DAYS = FAST_DAYS + RESTORE_DAYS + SPRINT_DAYS;
export const DEEP_REST_DAYS = 28;
export const VACATION_DAYS = 10;
export const WEEK_HOUR_START = 0;
export const WEEK_HOUR_END = 24;
export const SLOT_MINUTES = 30;
export const DAY_START_MIN = WEEK_HOUR_START * 60;
export const DAY_END_MIN = WEEK_HOUR_END * 60;
export const VISIBLE_MINUTES = DAY_END_MIN - DAY_START_MIN;
export const WEEK_COL_H = 24 * HOUR_H;
export const VIEW_SCROLL_TOP = VIEW_HOUR_START * HOUR_H;
export function pad2(n) { return String(n).padStart(2, '0'); }
export function formatYmd(d) {
  return `${ d.getFullYear() }-${ pad2(d.getMonth() + 1) }-${ pad2(d.getDate()) }`;
}
/** Day picker label, day first: "02 Monday 11" for 2026-11-02. */
export function dayLabel(ymd) {
  const d = parseYmd(ymd);
  if (!d) return String(ymd || '');
  return `${ymd.slice(8)} ${d.toLocaleDateString('en-US', { weekday: 'long' })} ${ymd.slice(5, 7)}`;
}
export function parseYmd(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return Number.isNaN(d.getTime()) ? null : d;
}
export function addDaysLocal(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return x;
}
export function mondayOnOrBefore(d) {
  const day = d.getDay();
  const back = day === 0 ? 6 : day - 1;
  return addDaysLocal(d, -back);
}
export function formatClock(min) {
  return `${ pad2(Math.floor(min / 60)) }:${ pad2(min % 60) }`;
}
export function hoursBetween(a, b) { return Math.max(0, (b - a) / 60); }
export function snapMin(min) { return Math.round(min / SLOT_MINUTES) * SLOT_MINUTES; }
export function clampVisibleMin(min) { return Math.max(DAY_START_MIN, Math.min(DAY_END_MIN, min)); }
export const WEEKDAY_SHORT = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
export const MONTH_SHORT_WS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function parseHHMM(str) {
  if (!str || typeof str !== 'string') return null;
  const m = str.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}
export function formatHHMM(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return pad2(h) + ':' + pad2(m);
}
export function snapCalMins(mins) { return Math.round(mins / CAL_SNAP) * CAL_SNAP; }
export function clampCalStart(startMins, duration) {
  const maxStart = CAL_DAY_END - Math.max(duration || CAL_MIN_DURATION, CAL_MIN_DURATION);
  return Math.max(CAL_DAY_START, Math.min(maxStart, startMins));
}
export function todayYmd() { return formatYmd(new Date()); }
