/** Where a task lands in a day: placement options and the free minute inside an interval. */
import { isTaskDay, blocksOnDate, stampActivityFromBlock } from './blocks.js';
import { formatHHMM, parseHHMM, state } from './state.js';

export function taskFitsBlock(task, block) {
  if (!block || block.rule === 'event') return false;
  if (block.rule === 'leverage') return task.lno === 'L';
  return true;
}

/** Placement options for a task on one date. */
export function placementsFor(task, ymd) {
  const opts = [];
  if (!isTaskDay(ymd)) return opts;
  const blocks = blocksOnDate(ymd);
  blocks.forEach(b => {
    if (taskFitsBlock(task, b) || b.rule === 'event') {
      opts.push({
        id: `in:${b.id}`,
        label: `Inside ${b.name} · ${formatHHMM(b.startMin)}`,
        blockId: b.id,
        replacesBlockId: null,
        start: formatHHMM(b.startMin),
      });
    }
    opts.push({
      id: `instead:${b.id}`,
      label: `Instead of ${b.name}`,
      blockId: null,
      replacesBlockId: b.id,
      start: formatHHMM(b.startMin),
    });
  });
  opts.push({
    id: 'free',
    label: 'Free time',
    blockId: null,
    replacesBlockId: null,
    start: null,
  });
  return opts;
}

export function currentPlacementId(task) {
  if (task.replacesBlockId) return `instead:${task.replacesBlockId}`;
  if (task.blockId) return `in:${task.blockId}`;
  if (task.date && task.start) return 'free';
  return '';
}

export function applyPlacement(task, ymd, placementId, freeStart) {
  const opt = placementsFor(task, ymd).find(o => o.id === placementId);
  if (!opt || !ymd) {
    task.date = null;
    task.start = null;
    task.blockId = null;
    task.replacesBlockId = null;
    return;
  }
  const prevSkip = task.replacesBlockId && task.date
    ? { date: task.date, blockId: task.replacesBlockId }
    : null;
  task.date = ymd;
  task.blockId = opt.blockId;
  task.replacesBlockId = opt.replacesBlockId;
  if (opt.id === 'free') {
    const mins = parseHHMM(freeStart || task.start || '09:00');
    task.start = formatHHMM(mins == null ? 9 * 60 : mins);
  } else {
    task.start = opt.start;
  }
  if (!Array.isArray(state.blockSkips)) state.blockSkips = [];
  if (prevSkip) {
    state.blockSkips = state.blockSkips.filter(s => !(s.date === prevSkip.date && s.blockId === prevSkip.blockId && s.taskId === task.id));
  }
  if (task.replacesBlockId) {
    state.blockSkips = state.blockSkips.filter(s => !(s.date === ymd && s.blockId === task.replacesBlockId));
    state.blockSkips.push({ date: ymd, blockId: task.replacesBlockId, taskId: task.id });
  }
  stampActivityFromBlock(task);
}

export const DAY_INTERVALS = [
  { id: 'start', label: 'Start', focus: 'morning', startMin: 7 * 60, endMin: 11 * 60 },
  { id: 'mid', label: 'Mid', focus: 'noon', startMin: 11 * 60 + 15, endMin: 15 * 60 + 30 },
  { id: 'late', label: 'Late', focus: 'afternoon / evening', startMin: 15 * 60 + 30, endMin: 21 * 60 },
];

export function intervalById(id) {
  return DAY_INTERVALS.find(i => i.id === id) || null;
}

export function intervalForTask(task) {
  if (!task) return '';
  if (intervalById(task.interval)) return task.interval;
  const mins = parseHHMM(task.start || '');
  if (mins == null) return '';
  const hit = DAY_INTERVALS.find(i => mins >= i.startMin && mins < i.endMin);
  return hit ? hit.id : '';
}

/** <select> value on the edit sheet meaning "leave the scheduled time alone". */
export const KEEP_TIME = '__keep';

/** True when saving the edit sheet should not touch the task's placement. */
export function placementUnchanged(task, ymd, interval) {
  if (interval === KEEP_TIME) return true;
  // '' is "Leave open" (unschedule), never "unchanged": a task outside every window offers KEEP_TIME instead.
  return !!task.date && ymd === task.date && interval !== '' && interval === intervalForTask(task);
}

function rangesOverlap(a0, a1, b0, b1) {
  return a0 < b1 && b0 < a1;
}

function clearReplacesSkip(task) {
  if (!task.replacesBlockId || !task.date) return;
  state.blockSkips = (state.blockSkips || []).filter(s => !(s.date === task.date && s.blockId === task.replacesBlockId && s.taskId === task.id));
}

/** Pick a minute inside the interval. Leverage prefers deep work; other tasks pack around events. */
export function placeInInterval(task, ymd, intervalId) {
  const interval = intervalById(intervalId);
  if (!task) return;
  if (!interval || !ymd) {
    clearReplacesSkip(task);
    task.date = null;
    task.start = null;
    task.interval = null;
    task.blockId = null;
    task.replacesBlockId = null;
    return;
  }
  const dur = Math.max(15, Number(task.duration) || 30);
  const blocks = blocksOnDate(ymd);
  const events = blocks.filter(b => b.rule === 'event');
  const leverage = task.lno === 'L'
    ? blocks.find(b => b.rule === 'leverage' && b.startMin < interval.endMin && b.endMin > interval.startMin)
    : null;
  const occupied = state.tasks
    .filter(t => t.id !== task.id && t.date === ymd && t.start)
    .map(t => {
      const start = parseHHMM(t.start);
      if (start == null) return null;
      return { start, end: start + (Number(t.duration) || 30) };
    })
    .filter(Boolean);

  function free(start) {
    const end = start + dur;
    if (start < interval.startMin || end > interval.endMin) return false;
    if (occupied.some(r => rangesOverlap(start, end, r.start, r.end))) return false;
    if (events.some(b => rangesOverlap(start, end, b.startMin, b.endMin))) return false;
    return true;
  }

  let chosen = null;
  if (leverage) {
    const prefer = Math.max(interval.startMin, leverage.startMin);
    if (free(prefer)) chosen = prefer;
  }
  if (chosen == null) {
    for (let m = interval.startMin; m + dur <= interval.endMin; m += 15) {
      if (free(m)) { chosen = m; break; }
    }
  }
  if (chosen == null) chosen = interval.startMin;

  clearReplacesSkip(task);
  task.date = ymd;
  task.interval = interval.id;
  task.start = formatHHMM(chosen);
  task.replacesBlockId = null;
  task.blockId = leverage && chosen >= leverage.startMin && chosen < leverage.endMin ? leverage.id : null;
  stampActivityFromBlock(task);
}
