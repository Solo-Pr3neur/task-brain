/**
 * Legacy skills list + Learn row helpers (T5). The utility × time matrix UI is gone: Develop is a
 * diagnostic now (js/develop.js), and old skills show there as a list that can become hypotheses.
 * Spaced reviews (+1/+7/+30) stay until Dojo takes them over.
 */
import { state, newTask, formatYmd, addDaysLocal } from './state.js';
import { nextOpenWeekday } from './blocks.js';
import { deps } from './deps.js';

export function skillQuadrant(utility, timeToLearn) {
  const u = utility === 'high' ? 'high' : 'low';
  const t = timeToLearn === 'high' ? 'high' : 'low';
  if (u === 'high' && t === 'low') return 'now';
  if (u === 'high' && t === 'high') return 'schedule';
  if (u === 'low' && t === 'low') return 'opportunistic';
  return 'decide';
}

export function normalizeSkill(s) {
  if (!s || typeof s !== 'object') return null;
  const utility = s.utility === 'high' ? 'high' : 'low';
  const timeToLearn = s.timeToLearn === 'high' ? 'high' : 'low';
  return {
    id: s.id || ('sk-' + Math.random().toString(36).slice(2, 8)),
    name: String(s.name || '').trim() || 'Skill',
    utility,
    timeToLearn,
    quadrant: skillQuadrant(utility, timeToLearn),
    ...(s.updatedAt ? { updatedAt: s.updatedAt } : {}),
  };
}

export function ensureSkills() {
  if (!Array.isArray(state.skills)) state.skills = [];
  state.skills = state.skills.map(normalizeSkill).filter(Boolean);
}

export function addSkill(name, utility, timeToLearn) {
  ensureSkills();
  const sk = normalizeSkill({ name, utility, timeToLearn });
  state.skills.push(sk);
  deps.save();
  if (typeof deps.renderDashboard === 'function') deps.renderDashboard();
  return sk;
}

/** Place a weekly Learn activity task on this week's Monday morning if missing. */
export function ensureWeeklyLearnBlock(skill) {
  const date = nextOpenWeekday(new Date(), 0);
  const name = `Learn: ${skill.name}`;
  const exists = state.tasks.some(t => t.date === date && t.name === name && t.activity === 'learn');
  if (exists) return;
  state.tasks.push(newTask(name, {
    projectId: 'personal',
    project: 'personal',
    domain: 'Personal',
    activity: 'learn',
    lane: 'learn',
    date,
    start: '09:00',
    duration: 60,
    status: 'todo',
    skillId: skill.id,
    lno: 'L',
  }));
}

/** After completing a learn session, schedule spaced reviews. */
export function createLearnReviews(task) {
  if (!task || task.activity !== 'learn') return;
  const base = task.date ? new Date(task.date + 'T12:00:00') : new Date();
  [1, 7, 30].forEach(days => {
    const d = addDaysLocal(base, days);
    const name = `Review: ${task.name.replace(/^Learn:\s*/i, '')} (+${days}d)`;
    const date = formatYmd(d);
    if (state.tasks.some(t => t.name === name && t.date === date)) return;
    state.tasks.push(newTask(name, {
      projectId: task.projectId || task.project,
      project: task.projectId || task.project,
      domain: task.domain || 'Personal',
      activity: 'learn',
      lane: 'learn',
      date,
      start: '09:00',
      duration: 30,
      status: 'todo',
      skillId: task.skillId || null,
      lno: 'N',
    }));
  });
  deps.save();
}

export function removeSkill(id) {
  ensureSkills();
  state.skills = state.skills.filter(s => s.id !== id);
  deps.save();
  deps.renderDevelop();
}

// Hook done toggle for learn reviews — called from state.toggleTaskDone via patch below
export function onTaskDoneMaybeLearn(t, becameDone) {
  // Learning for a Dojo order: once Dojo keeps progress, spaced review is Dojo's job (js/dojo.js).
  if (becameDone && t.activity === 'learn' && !String(t.name).startsWith('Review:') && !deps.dojoOwnsReviews(t)) {
    createLearnReviews(t);
  }
}
