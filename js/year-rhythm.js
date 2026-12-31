/** The 364-day year rhythm: anchors, work windows, hour logs and the painted year. */
import {
  formatYmd, addDaysLocal, YEAR_DAYS, parseYmd, SLOT_MINUTES, pad2, MONTH_SHORT_WS, WEEKDAY_SHORT,
  DAY_END_MIN, DAY_START_MIN, mondayOnOrBefore, FAST_DAYS, RESTORE_DAYS, SPRINT_DAYS, DEEP_REST_DAYS,
  VACATION_DAYS,
} from './time.js';
import { state } from './state.js';

export function defaultYearStartMonday() {
  const jan1 = new Date(new Date().getFullYear(), 0, 1);
  const day = jan1.getDay();
  const forward = day === 0 ? 1 : day === 1 ? 0 : 8 - day;
  return formatYmd(addDaysLocal(jan1, forward));
}
export function clampDay(n) { return Math.max(0, Math.min(YEAR_DAYS - 1, n | 0)); }
export function weekdayOfDay(day) { return ((day % 7) + 7) % 7; }
export function weekdayTarget(w) { return w === 'thu' ? 3 : 4; }
export function snapToWeekday(day, w) {
  const target = weekdayTarget(w);
  const cur = weekdayOfDay(day);
  let delta = target - cur;
  if (delta > 3) delta -= 7;
  if (delta < -3) delta += 7;
  return clampDay(day + delta);
}
export function seedYearRhythm(anchor) {
  return {
    version: 1,
    yearStartMonday: anchor || defaultYearStartMonday(),
    cycles: [{ startDay: 7 }, { startDay: 98 }, { startDay: 189 }, { startDay: 280 }],
    deepRest: { startDay: 231 },
    vacations: [
      { startDay: 32, startWeekday: 'fri' },
      { startDay: 123, startWeekday: 'fri' },
      { startDay: 263, startWeekday: 'fri' },
      { startDay: 319, startWeekday: 'fri' },
    ],
    hourLogs: [],
    workSchedule: defaultWorkSchedule(),
  };
}
/**
 * A new plan: a plain work week and nothing else in the year. The dates of the example year stay in it, unused,
 * for when someone tries it (`plannedRest`).
 */
export function emptyYearRhythm(anchor) {
  const week = { startWeekday: 0, startHour: 9, endWeekday: 4, endHour: 17 };
  const s = defaultWorkSchedule();
  return {
    ...seedYearRhythm(anchor), plannedRest: false, dayBlocks: [],
    workSchedule: { long: { ...s.long, ...week }, short: { ...s.short, ...week } },
  };
}
export function newHourLogId() {
  return 'hl-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}
export function normalizeHourLogs(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(item => {
    if (!item || typeof item !== 'object') return null;
    const date = String(item.date || '');
    if (!parseYmd(date)) return null;
    let startMin = Math.round(Number(item.startMin));
    let endMin = Math.round(Number(item.endMin));
    if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) return null;
    startMin = Math.max(0, Math.min(24 * 60 - 1, startMin));
    endMin = Math.max(startMin + SLOT_MINUTES, Math.min(24 * 60, endMin));
    return {
      id: item.id ? String(item.id) : newHourLogId(), date, startMin, endMin, label: item.label ? String(item.label) : undefined,
      ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
    };
  }).filter(Boolean);
}

export function defaultWorkSchedule() {
  return {
    long: { months: [8,9,10,11,0,1,2], startWeekday: 0, startHour: 12, endWeekday: 4, endHour: 12 },
    short: { months: [3,4,5,6,7], startWeekday: 0, startHour: 12, endWeekday: 3, endHour: 12 },
  };
}
export function clampHour(n) { return Math.max(0, Math.min(23, Math.round(Number(n)) || 0)); }
export function clampWeekdayIdx(n) { return Math.max(0, Math.min(6, Math.round(Number(n)) || 0)); }
export function normalizeSeasonSpec(raw, fallback) {
  if (!raw || typeof raw !== 'object') return { ...fallback, months: [...fallback.months] };
  let months = [];
  if (Array.isArray(raw.months)) { months = raw.months.map(m => Math.round(Number(m))).filter(m => m >= 0 && m <= 11); } else if (raw.fromMonth != null && raw.toMonth != null) {
    const fromM = Math.max(0, Math.min(11, Math.round(Number(raw.fromMonth)) || 0));
    const toM = Math.max(0, Math.min(11, Math.round(Number(raw.toMonth)) || 0));
    let m = fromM;
    for (let i = 0; i < 12; i++) { months.push(m); if (m === toM) break; m = (m + 1) % 12; }
  }
  if (!months.length) months = [...fallback.months];
  return { months: [...new Set(months)].sort((a,b) => a - b), startWeekday: clampWeekdayIdx(raw.startWeekday ?? fallback.startWeekday), startHour: clampHour(raw.startHour ?? fallback.startHour), endWeekday: clampWeekdayIdx(raw.endWeekday ?? fallback.endWeekday), endHour: clampHour(raw.endHour ?? fallback.endHour) };
}
export function normalizeWorkSchedule(raw) {
  const base = defaultWorkSchedule();
  if (!raw || typeof raw !== 'object') return base;
  return { long: normalizeSeasonSpec(raw.long, base.long), short: normalizeSeasonSpec(raw.short, base.short) };
}
export function workWindowFromMonth(monthIndex, schedule) {
  return schedule.short.months.includes(monthIndex) ? 'short' : 'long';
}
export function seasonSpec(schedule, window) {
  return (schedule || defaultWorkSchedule())[window];
}
export function hourLabel(h) {
  if (h === 0) return 'midnight';
  if (h === 12) return 'noon';
  return pad2(h) + ':00';
}
export function monthsLabel(months) {
  if (!months.length) return '—';
  const names = months.map(m => MONTH_SHORT_WS[m]);
  const sorted = [...months].sort((a,b) => a - b);
  let contiguous = true;
  for (let i = 1; i < sorted.length; i++) if (sorted[i] !== sorted[i-1] + 1) { contiguous = false; break; }
  if (contiguous) return names[0] + (names.length > 1 ? '–' + names[names.length-1] : '');
  if (sorted[0] === 0 && sorted[sorted.length-1] === 11) {
    let gapAt = -1;
    for (let i = 1; i < sorted.length; i++) if (sorted[i] !== sorted[i-1] + 1) { gapAt = sorted[i-1] + 1; break; }
    if (gapAt >= 0) {
      const afterGap = sorted.find(m => m > gapAt) ?? sorted[0];
      return MONTH_SHORT_WS[afterGap] + '–' + MONTH_SHORT_WS[gapAt - 1];
    }
  }
  return names[0] + '–' + names[names.length - 1];
}
export function workWindowLabel(spec) {
  return 'work to ' + WEEKDAY_SHORT[spec.endWeekday] + ' ' + hourLabel(spec.endHour);
}
export function workWindowRuleText(spec) {
  return monthsLabel(spec.months) + ' · ' + WEEKDAY_SHORT[spec.startWeekday] + ' ' + hourLabel(spec.startHour)
    + ' → ' + WEEKDAY_SHORT[spec.endWeekday] + ' ' + hourLabel(spec.endHour);
}
export function seasonalWorkShadeRange(kind, weekday, spec) {
  if (kind !== 'work') return null;
  if (weekday < spec.startWeekday || weekday > spec.endWeekday) return null;
  const startMin = spec.startHour * 60;
  const endMin = spec.endHour * 60;
  if (spec.startWeekday === spec.endWeekday) {
    return { startMin, endMin: Math.max(endMin, startMin + SLOT_MINUTES) };
  }
  if (weekday === spec.startWeekday) return { startMin, endMin: DAY_END_MIN };
  if (weekday === spec.endWeekday) return { startMin: DAY_START_MIN, endMin };
  return { startMin: DAY_START_MIN, endMin: DAY_END_MIN };
}
/** Aggregation only — painting rules unchanged. */
export function statsBuckets(counts) {
  return { work: (counts.work || 0) + (counts.sprint || 0), free: (counts.free || 0) + (counts.vacation || 0), reset: (counts.fast || 0) + (counts.restore || 0) + (counts.deepRest || 0), conflict: counts.conflict || 0 };
}
export function mondayOfWeek(day) {
  return clampDay(day - weekdayOfDay(day));
}
export function dateForDay(anchorYmd, day) {
  const start = parseYmd(anchorYmd);
  if (!start) return null;
  return addDaysLocal(start, day);
}
export function normalizeRhythm(raw) {
  const base = seedYearRhythm();
  if (!raw || raw.version !== 1) return base;
  const anchor = parseYmd(raw.yearStartMonday);
  const yearStartMonday = formatYmd(mondayOnOrBefore(anchor || parseYmd(defaultYearStartMonday())));
  const cycles = Array.isArray(raw.cycles) && raw.cycles.length === 4
    ? raw.cycles.map(c => ({ startDay: clampDay(c.startDay) }))
    : base.cycles;
  const deepRest = raw.deepRest
    ? { startDay: clampDay(raw.deepRest.startDay) }
    : base.deepRest;
  const vacations = Array.isArray(raw.vacations) && raw.vacations.length === 4
    ? raw.vacations.map(v => {
        const startWeekday = v.startWeekday === 'thu' ? 'thu' : 'fri';
        return { startWeekday, startDay: snapToWeekday(clampDay(v.startDay), startWeekday) };
      })
    : base.vacations;
  return {
    version: 1, yearStartMonday, cycles, deepRest, vacations,
    ...(raw.plannedRest === false ? { plannedRest: false } : {}),
    workSchedule: normalizeWorkSchedule(raw.workSchedule),
    dayBlocks: Array.isArray(raw.dayBlocks) ? raw.dayBlocks : null,
  };
}
export function rhythmWithHours() {
  return { ...state.yearRhythm, hourLogs: state.yearHourLogs };
}
export function paintYear(rhythm) {
  const cells = Array.from({ length: YEAR_DAYS }, (_, day) => ({ day, kind: null, labels: [] }));
  const mark = (start, len, kind, label) => {
    for (let i = 0; i < len; i++) {
      const d = start + i;
      if (d < 0 || d >= YEAR_DAYS) continue;
      if (cells[d].kind && cells[d].kind !== kind) { cells[d].kind = 'conflict';
        cells[d].labels.push(label); } else { cells[d].kind = kind;
        cells[d].labels.push(label); }
    }
  };
  if (rhythm.plannedRest !== false) {
    rhythm.cycles.forEach((c, i) => {
      const n = i + 1;
      mark(c.startDay, FAST_DAYS, 'fast', `C${ n } fast`);
      mark(c.startDay + FAST_DAYS, RESTORE_DAYS, 'restore', `C${ n } restore`);
      mark(c.startDay + FAST_DAYS + RESTORE_DAYS, SPRINT_DAYS, 'sprint', `C${ n } sprint`);
    });
    mark(rhythm.deepRest.startDay, DEEP_REST_DAYS, 'deepRest', 'Deep rest');
    rhythm.vacations.forEach((v, i) => {
      mark(snapToWeekday(v.startDay, v.startWeekday), VACATION_DAYS, 'vacation', `Vac ${ i + 1 }`);
    });
  }
  for (const cell of cells) {
    if (cell.kind === 'conflict') continue;
    if (cell.kind) continue;
    const date = dateForDay(rhythm.yearStartMonday, cell.day);
    if (!date) { cell.kind = 'free'; continue; }
    const workSched = rhythm.workSchedule || defaultWorkSchedule();
    const window = workWindowFromMonth(date.getMonth(), workSched);
    const spec = seasonSpec(workSched, window);
    const wd = weekdayOfDay(cell.day);
    if (wd >= spec.startWeekday && wd <= spec.endWeekday) { cell.kind = 'work';
      cell.labels = [workWindowLabel(spec)]; } else { cell.kind = 'free';
      cell.labels = ['off']; }
  }
  return cells;
}
export function dayIndexToday(rhythm) {
  const start = parseYmd(rhythm.yearStartMonday);
  if (!start) return null;
  const today = new Date();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((t0 - start) / 86400000);
  return ((diff % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS;
}
