/** Validated plan items to tasks, with a report per row. */
import { weekMondayForImport } from './import-plan.js';
import {
  addDomainsFromItems, resolveDomainProject, domainFromName, ensureProjectRecord, normalizePriority, normalizePressure,
  snapLength, HHMM_RE, DAY_OFFSET, SLOT_START, SIZE_WORDS, LNO_WORDS, ACTIVITY_ALIASES, parseWho, IMPORT_FIELDS,
} from './import-rows.js';
import { addDaysLocal, dayLabel, formatYmd, formatHHMM, newTask, state } from './state.js';
import { domainLabel } from './domains.js';

/**
 * @param {{ monday?: Date, source?: string }} [opts] monday defaults to the selected Year week
 * @returns {{ tasks: object[], rows: {row:number, level:string, message:string}[] }}
 */
export function validateAndBuildItems(items, opts = {}) {
  // First, so a row that only has the domain in its name finds one that another row brought in.
  const reports = addDomainsFromItems(items);
  const tasks = [];
  const nextFree = {};
  const mon = opts.monday || weekMondayForImport();

  items.forEach((item, i) => {
    const row = item._row != null ? item._row : i + 1;
    const warnings = [];
    const nameRaw = String(item.name || '').trim();
    if (!nameRaw) {
      reports.push({ row, level: 'error', message: 'No task name' });
      return;
    }
    let status = item.status || 'todo';
    let name = nameRaw;
    if (/✕|✗|×/.test(name)) {
      status = 'done';
      name = name.replace(/\s*[✕✗×]\s*$/u, '').trim();
    }
    if (/^dump$/i.test(name)) {
      status = 'someday';
    }
    let dom = resolveDomainProject(item.domain || item.projectDomain);
    if (!dom.domain && domainFromName(name)) {
      dom = { ...domainFromName(name), warnings: [] };
      reports.push({ row, level: 'info', message: `Domain taken from the name: ${domainLabel(dom.domain)}${dom.project ? ' / ' + dom.project : ''} ("${name}")` });
    }
    warnings.push(...(dom.warnings || []));
    if (!dom.domain) {
      // Missing domain → Personal / Unassigned — never invent a project from the task name.
      dom = { domain: 'Personal', project: 'Unassigned', warnings: [] };
      const dup = warnings.indexOf('missing domain');
      if (dup >= 0) warnings.splice(dup, 1);
      warnings.push('No domain given — put under Personal / Unassigned');
    }
    const projectLabel = item.project || dom.project || domainLabel(dom.domain);
    const projectId = ensureProjectRecord(dom.domain, projectLabel);

    // Finished items only need a name and a domain; missing planning fields are not worth a warning.
    const done = status === 'done';
    const pr = normalizePriority(item.priority);
    if (pr.error) { reports.push({ row, level: 'error', message: pr.error + ` ("${name}")` }); return; }
    if (pr.warning && !done) warnings.push(pr.warning);

    const tp = normalizePressure(item.timepressure);
    if (tp.error) { reports.push({ row, level: 'error', message: tp.error + ` ("${name}")` }); return; }

    const len = snapLength(item.length);
    if (len.warning && !done) warnings.push(len.warning);

    let slotKey = String(item.slot || '').trim().toLowerCase();
    const dayKey = String(item.weekday || '').trim().toLowerCase();
    const startRaw = String(item.start || '').trim();
    const fixed = startRaw.match(HHMM_RE);
    if (startRaw && !fixed) warnings.push(`Start "${startRaw}" is not a time like 09:30 — ignored`);
    let start = null;
    let date = null;
    if (dayKey && DAY_OFFSET[dayKey] == null) {
      reports.push({ row, level: 'error', message: `Day "${item.weekday}" is not a weekday ("${name}")` });
      return;
    }
    if (slotKey && SLOT_START[slotKey] == null) {
      reports.push({ row, level: 'error', message: `Time of day "${item.slot}" is not morning, afternoon or evening ("${name}")` });
      return;
    }
    if (!dayKey && (slotKey || fixed)) {
      // A time without a day cannot be placed: keep the task, unscheduled.
      warnings.push('Time given but no day — left unscheduled');
    } else if (dayKey) {
      const dayDate = addDaysLocal(mon, DAY_OFFSET[dayKey]);
      date = formatYmd(dayDate);
      if (fixed) {
        start = `${fixed[1].padStart(2, '0')}:${fixed[2]}`;
      } else {
        if (!slotKey) { slotKey = 'morning'; warnings.push('Day given but no time — placed in the morning'); }
        const stackKey = date + '|' + slotKey;
        const preferred = SLOT_START[slotKey];
        const placed = nextFree[stackKey] != null ? nextFree[stackKey] : preferred;
        start = formatHHMM(placed);
        nextFree[stackKey] = placed + len.value;
      }
    }

    let reviewAt = item.reviewAt || null;
    if (status === 'someday' && !reviewAt) {
      reviewAt = formatYmd(addDaysLocal(mon, 7));
      reports.push({ row, level: 'info', message: `Backlog item — first review on ${dayLabel(reviewAt)} ("${name}")` });
    }

    // Size column wins; without one, size follows priority.
    const sizeRaw = String(item.size || '').trim().toLowerCase();
    let size = SIZE_WORDS[sizeRaw] || null;
    if (sizeRaw && !size) warnings.push(`Size "${item.size}" is not Simple, Mid or Complex — guessed from priority`);
    if (!size) {
      if (pr.value >= 3) size = 'complex';
      else if (pr.value >= 2) size = 'mid';
      else if (pr.value >= 1) size = 'simple';
    }

    const activityRaw = String(item.activity || '').trim().toLowerCase();
    const activityWord = ACTIVITY_ALIASES[activityRaw] || activityRaw;
    const activity = ['research', 'communicate', 'act', 'learn'].includes(activityWord) ? activityWord : 'act';
    if (activityRaw && activity !== activityWord) warnings.push(`Activity "${item.activity}" is not one of Research, Communicate, Act, Learn — set to Act`);
    const lnoRaw = String(item.lno || '').trim().toLowerCase();
    const lno = LNO_WORDS[lnoRaw] || null;
    if (lnoRaw && !lno) warnings.push(`Importance "${item.lno}" is not L, N or O (Leverage, Neutral, Overhead) — left empty`);
    const who = item.who != null && item.who !== ''
      ? parseWho(item.who)
      : { assignee: item.assignee, delegateTo: String(item.delegateTo || '').trim() };
    const task = newTask(name, {
      project: projectId,
      projectId,
      domain: dom.domain,
      lane: activity,
      activity,
      date,
      start,
      duration: len.value,
      done: status === 'done',
      status,
      reviewAt,
      reviewSkips: 0,
      blocking: tp.value === 'urgent' ? true : null,
      note: String(item.description || '').trim(),
      size,
      priority: pr.value,
      timepressure: tp.value,
      lno,
      ...who,
    });
    if (String(item.parent || '').trim()) task._parentName = String(item.parent).trim();
    task._row = row;
    task.imported = { from: opts.source || formatYmd(mon) };
    IMPORT_FIELDS.forEach(f => { task.imported[f] = task[f] ?? null; });
    tasks.push(task);
    warnings.forEach(w => reports.push({ row, level: 'warn', message: `${w} ("${name}")` }));
  });

  linkParents(tasks, reports);
  return { tasks, rows: reports };
}

/** Parent column: a row becomes a subtask of the row (or open task) with that Key word. */
function linkParents(tasks, reports) {
  const key = n => String(n || '').trim().toLowerCase();
  const inFile = new Map();
  tasks.forEach(t => { if (!inFile.has(key(t.name))) inFile.set(key(t.name), t); });
  tasks.forEach(t => {
    const wanted = t._parentName;
    delete t._parentName;
    const row = t._row;
    delete t._row;
    if (!wanted) return;
    const parent = inFile.get(key(wanted))
      || state.tasks.find(x => !x.done && x.status !== 'someday' && key(x.name) === key(wanted));
    if (!parent || parent === t || parent.parentId) {
      reports.push({ row, level: 'warn', message: `Parent "${wanted}" not found — kept as a top-level task ("${t.name}")` });
      return;
    }
    t.parentId = parent.id;
  });
}
