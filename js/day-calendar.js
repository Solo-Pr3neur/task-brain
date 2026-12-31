/** Dashboard day calendar: hour rows, folded night, blocks. */
import { taskDomain } from './project-board.js';
import {
  HOUR_H, state, CAL_DAY_START, CAL_DAY_END, parseHHMM, DEFAULT_DURATION, formatHHMM, todayYmd, parseYmd,
  ensureDashCalDate, formatYmd, addDaysLocal, esc, pad2, projectClass, projectCssVars, chipControlsHTML,
  VIEW_SCROLL_TOP,
} from './state.js';
import { domainStyleVar } from './domains.js';
import { allDayOnDate, blocksOnDate } from './blocks.js';
import { seriesDetails } from './recurring.js';
import { renderNextUp } from './next-up.js';
import { doneBoxHTML, deferButtonHTML } from './defer.js';
import { recoveriesOnDate, recoveryLabelHTML } from './recovery.js';
import { actOn, stop, act } from './actions.js';

/*
 * Hour rows of the day calendar. Night (23:00–06:00) can fold into thin rows; the waking hours then
 * share the panel's height. A device preference, so it is kept in this browser only.
 */
const NIGHT_ROW_H = 6;
const isNightHour = h => h < 6 || h >= 23;
let hourH = Array(24).fill(HOUR_H);
let hourTop = hourH.map((_, h) => h * HOUR_H).concat(24 * HOUR_H);

export function foldNightOn() {
  try { return localStorage.getItem('dayplanner_fold_night') === '1'; } catch (e) { return false; }
}

export function toggleFoldNight() {
  try { localStorage.setItem('dayplanner_fold_night', foldNightOn() ? '0' : '1'); } catch (e) {}
  state.dayCalScrolledOnce = false;
  renderDayCalendar();
}

function layoutHours(root) {
  if (!foldNightOn()) hourH = Array(24).fill(HOUR_H);
  else {
    const avail = root ? root.clientHeight : 0;
    const day = Math.max(HOUR_H, Math.floor((avail - 7 * NIGHT_ROW_H - 2) / 17));
    hourH = Array.from({ length: 24 }, (_, h) => (isNightHour(h) ? NIGHT_ROW_H : day));
  }
  hourTop = [0];
  hourH.forEach((v, h) => hourTop.push(hourTop[h] + v));
}

export function minsToY(mins) {
  const m = Math.max(CAL_DAY_START, Math.min(CAL_DAY_END, mins));
  const h = Math.min(23, Math.floor(m / 60));
  return hourTop[h] + ((m - h * 60) / 60) * hourH[h];
}
export function yToMins(y) {
  const v = Math.max(0, Math.min(hourTop[24], y));
  let h = 0;
  while (h < 23 && hourTop[h + 1] <= v) h++;
  return h * 60 + ((v - hourTop[h]) / hourH[h]) * 60;
}
/** Height of a block from start to start + duration (at least one readable line). */
export function spanToH(start, duration) { return Math.max(minsToY(start + duration) - minsToY(start), 28); }
export function applyCalBlockStyle(el, t) {
  const startMins = parseHHMM(t.start);
  if (startMins == null) return;
  const dur = t.duration || DEFAULT_DURATION;
  el.style.top = minsToY(startMins) + 'px';
  el.style.height = spanToH(startMins, dur) + 'px';
  const timeEl = el.querySelector('.cal-block-time');
  if (timeEl) timeEl.textContent = t.start + '–' + formatHHMM(startMins + dur);
}

export function shiftDashDay(delta) {
  if (!delta) {
    state.dashCalDate = todayYmd();
  } else {
    const cur = parseYmd(ensureDashCalDate()) || new Date();
    state.dashCalDate = formatYmd(addDaysLocal(cur, delta));
  }
  renderDayCalendar();
}

export function renderDayCalendar() {
  const root = document.getElementById('day-calendar');
  if (!root) return;
  const prevScroll = root.scrollTop;
  const ymd = ensureDashCalDate();
  const title = document.getElementById('dash-day-title');
  if (title) title.textContent = ymd === todayYmd() ? `Today · ${ymd}` : ymd;
  renderNextUp();
  const allDay = document.getElementById('dash-day-allday');
  if (allDay) {
    const items = allDayOnDate(ymd);
    allDay.hidden = !items.length;
    allDay.innerHTML = items.map(b => `<span class="allday-chip" style="${domainStyleVar(b.domain)}">${esc(b.name)}</span>`).join('');
  }
  const folded = foldNightOn();
  root.classList.toggle('night-folded', folded);
  const nightBtn = document.getElementById('night-toggle');
  if (nightBtn) {
    nightBtn.setAttribute('aria-pressed', String(folded));
    nightBtn.setAttribute('aria-label', folded ? 'Show night' : 'Fold night');
    nightBtn.innerHTML = `☾<span class="night-label"> ${ folded ? 'Show night' : 'Fold night' }</span>`;
  }
  layoutHours(root);
  const hours = [];
  for (let h = 0; h < 24; h++) {
    hours.push(`<div class="day-hour ${ folded && isNightHour(h) ? 'night' : '' }" data-hour="${ h }" style="height:${ hourH[h] }px">
      <div class="day-hour-label">${ pad2(h) }:00</div>
      <div class="day-slot"
        ${actOn('dragover', 'calSlotDragOver', '$event')}
        ${actOn('dragleave', 'calSlotDragLeave', '$event')}
        ${actOn('drop', 'calSlotDrop', '$event', h)}></div>
    </div>`);
  }
  const dayTasks = state.tasks.filter(t => t.date === ymd && t.start && !(state.hideDone && t.done));
  const blocks = dayTasks.map(t => {
    const startMins = parseHHMM(t.start);
    if (startMins == null) return '';
    const dur = t.duration || DEFAULT_DURATION;
    const running = !!t.timerStartedAt;
    const endLabel = formatHHMM(startMins + dur);
    return `<div class="cal-block ${ projectClass(t.project) } ${ t.done ? 'done' : '' } ${ running ? 'timer-running' : '' }" data-id="${ t.id }"
        style="${ projectCssVars(t.project) }${ domainStyleVar(taskDomain(t)) }top:${ minsToY(startMins) }px;height:${ spanToH(startMins, dur) }px;"
        title="${ esc(t.name) } · ${ esc(t.start) }–${ esc(endLabel) }"
        ${actOn('pointerdown', 'calBlockPointerDown', '$event')}>
      <div class="cal-block-top">
        <div class="cal-block-name">${ esc(t.name) }</div>
        <div class="card-actions"${stop('pointerdown', 'click')}>
          ${ chipControlsHTML(t) }${ doneBoxHTML(t) }${ deferButtonHTML(t) }
        </div>
      </div>
      <div class="cal-resize" data-resize="1"></div>
    </div>`;
  }).join('');
  const bands = blocksOnDate(ymd).map(b => {
    const top = minsToY(b.startMin);
    const height = Math.max(0, minsToY(b.endMin) - top);
    return `<div class="cal-protocol ${b.rule === 'event' ? 'event' : 'open'}" style="${domainStyleVar(b.domain)}top:${top}px;height:${height}px"
        title="${esc(b.name)} · ${esc(formatHHMM(b.startMin))}–${esc(formatHHMM(b.endMin))} · ${esc(seriesDetails(b))}">
      <span>${esc(b.name)}</span>
    </div>`;
  }).join('');
  // A break after each long task, where the time after it is free.
  const breaks = recoveriesOnDate(ymd).filter(({ t }) => !(state.hideDone && t.done)).map(({ t, r }) => {
    const top = minsToY(r.start);
    return `<div class="cal-recovery ${ r.planned ? 'planned' : '' } kind-${ r.kind }" style="top:${ top }px;height:${ Math.max(14, minsToY(r.end) - top) }px"
        title="${ esc(r.planned ? 'Break after ' : 'Suggested break after ') }${ esc(t.name) }">
      <span class="cal-recovery-label">${ recoveryLabelHTML(r) }</span>
      <span class="cal-recovery-actions">
        <button type="button" class="cal-recovery-btn" ${act('planRecovery', t.id)} title="${ r.planned ? 'Back to a suggestion' : 'Take this break' }" aria-label="${ r.planned ? 'Unplan break' : 'Take this break' }">${ r.planned ? '↺' : '✓' }</button>
        <button type="button" class="cal-recovery-btn" ${act('skipRecovery', t.id)} title="No break after this task" aria-label="Skip break">×</button>
      </span>
    </div>`;
  }).join('');
  root.innerHTML = `<div class="day-hours" style="height:${ hourTop[24] }px;min-height:0">${ hours.join('') }</div><div class="cal-blocks" style="height:${ hourTop[24] }px;min-height:0">${ bands }${ breaks }${ blocks }</div>`;
  if (state.dayCalScrolledOnce) root.scrollTop = prevScroll;
  else { root.scrollTop = folded ? 0 : VIEW_SCROLL_TOP; state.dayCalScrolledOnce = true; }
}
