/** Notes: loose thoughts, sometimes about a project. Each one ends as a task, in a task, or deleted. */
import { state, esc, newTask, uid } from './state.js';
import { deps } from './deps.js';
import { act } from './actions.js';
import { getProject } from './projects.js';
import { domainDotHTML } from './domains.js';

const MAX_NAME = 120;

export function normalizeNotes(list) {
  return (Array.isArray(list) ? list : [])
    .filter(n => n && n.id && String(n.text || '').trim())
    .map(n => ({ ...n, id: String(n.id), text: String(n.text), projectId: n.projectId || null, createdAt: n.createdAt || null }));
}

const find = id => state.notes.find(n => n.id === id);
const remove = id => { state.notes = state.notes.filter(n => n.id !== id); };

export function addNote(text, projectId = null) {
  const t = String(text || '').trim();
  if (!t) return null;
  const note = { id: uid(), text: t, projectId: projectId || null, createdAt: new Date().toISOString() };
  state.notes.unshift(note);
  deps.save();
  renderNotes();
  return note;
}

/** First line is the name; the rest, or a first line too long for a name, goes into the task's note. */
export function noteToTaskFields(text) {
  const [first, ...rest] = String(text).trim().split('\n');
  const long = first.length > MAX_NAME;
  return {
    name: long ? `${first.slice(0, MAX_NAME - 1).trimEnd()}…` : first.trim(),
    note: long ? String(text).trim() : rest.join('\n').trim(),
  };
}

export function noteMakeTask(id) {
  const n = find(id);
  if (!n) return;
  const { name, note } = noteToTaskFields(n.text);
  const p = getProject(n.projectId);
  const t = newTask(name, { note, ...(p ? { projectId: p.id, project: p.id, domain: p.domain } : {}) });
  state.tasks.push(t);
  remove(id);
  state.planPickId = t.id;
  state.planEditId = null;
  deps.save();
  deps.render();
  document.querySelector('#plan-wizard .plan-q')?.scrollIntoView({ block: 'nearest' });
}

export function noteAddToTask(id, taskId) {
  const n = find(id);
  const t = state.tasks.find(x => x.id === taskId);
  if (!n || !t) return;
  t.note = [String(t.note || '').trim(), n.text].filter(Boolean).join('\n\n');
  remove(id);
  open = null;
  deps.save();
  deps.render();
  deps.renderDashboard();
  say(`Added to “${t.name}”.`);
}

export function noteAddPicked(id) { noteAddToTask(id, document.getElementById('note-task')?.value); }

/* ---------- Organize → Notes ---------- */

/** The one note with its picker or editor open: { id, mode: 'pick' | 'edit' }. */
let open = null;
let deleted = null;

function say(text, undo = false) {
  const el = document.getElementById('notes-msg');
  if (el) el.innerHTML = `${esc(text)}${undo ? ` <button type="button" class="btn btn-link" ${act('noteUndoDelete')}>Undo</button>` : ''}`;
}

export function noteOpen(id, mode) {
  open = open && open.id === id && open.mode === mode ? null : { id, mode };
  renderNotes();
  document.querySelector('#notes-panel .note-form :is(textarea, select)')?.focus();
}

export function noteSave(id) {
  const n = find(id);
  const text = document.getElementById('note-text')?.value.trim();
  if (!n || !text) return;
  n.text = text;
  n.projectId = document.getElementById('note-project')?.value || null;
  open = null;
  deps.save();
  renderNotes();
}

export function noteDelete(id) {
  const n = find(id);
  if (!n) return;
  deleted = n;
  remove(id);
  open = null;
  deps.save();
  renderNotes();
  say('Note deleted.', true);
}
export function noteUndoDelete() {
  if (!deleted) return;
  state.notes.unshift(deleted);
  deleted = null;
  deps.save();
  renderNotes();
  say('');
}

function formHTML(n) {
  if (!open || open.id !== n.id) return '';
  if (open.mode === 'pick') {
    const tasks = state.tasks.filter(t => !t.done).sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="note-form"><label class="plan-field">Add to
      <select id="note-task"><option value="">Pick a task…</option>
        ${tasks.map(t => `<option value="${esc(t.id)}">${esc(t.name)}${t.status === 'someday' ? ' (backlog)' : ''}</option>`).join('')}
      </select></label>
      <div class="note-actions"><button type="button" class="btn primary" ${act('noteAddPicked', n.id)}>Add</button>
        <button type="button" class="btn" ${act('noteOpen', n.id, 'pick')}>Cancel</button></div></div>`;
  }
  const projects = (state.projects || []).filter(p => p.status !== 'archived' && p.id !== 'unassigned');
  return `<div class="note-form">
      <label class="plan-field">Note <textarea id="note-text" rows="3">${esc(n.text)}</textarea></label>
      <label class="plan-field">Project
        <select id="note-project"><option value="">None</option>
          ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === n.projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select></label>
      <div class="note-actions"><button type="button" class="btn primary" ${act('noteSave', n.id)}>Save</button>
        <button type="button" class="btn" ${act('noteOpen', n.id, 'edit')}>Cancel</button></div>
    </div>`;
}

export function renderNotes() {
  const el = document.getElementById('notes-panel');
  if (!el) return;
  const sum = document.getElementById('notes-summary');
  if (sum) sum.innerHTML = `Notes${state.notes.length ? ` <span class="panel-count">${state.notes.length}</span>` : ''}`;
  el.innerHTML = state.notes.length ? state.notes.map(n => {
    const p = getProject(n.projectId);
    const editing = open && open.id === n.id && open.mode === 'edit';
    return `<div class="note-row">
      ${editing ? '' : `<div class="note-main">
        <p class="note-text">${esc(n.text)}</p>
        ${p ? `<span class="note-project">${domainDotHTML(p.domain)}${esc(p.name)}</span>` : ''}
      </div>
      <div class="note-actions">
        <button type="button" class="btn" ${act('noteMakeTask', n.id)}>Make a task</button>
        <button type="button" class="btn" aria-expanded="${!!(open && open.id === n.id)}" ${act('noteOpen', n.id, 'pick')}>Add to a task</button>
        <button type="button" class="btn" ${act('noteOpen', n.id, 'edit')}>Edit</button>
        <button type="button" class="btn" ${act('noteDelete', n.id)} title="Delete" aria-label="Delete note">✕</button>
      </div>`}
      ${formHTML(n)}
    </div>`;
  }).join('') : '<p class="dash-inbox-empty">Nothing noted. Write one with + on any tab.</p>';
}
