/** What a task holds beyond its one line, shown in place under it: on the Act board and in Needs you. */
import { esc, dayLabel } from './state.js';
import { getProject } from './projects.js';
import { act } from './actions.js';

export function taskDetailsHTML(t) {
  const project = getProject(t.projectId || t.project);
  const subs = (t.subtasks || []).filter(s => s.text);
  const facts = [
    project && esc(project.name),
    t.duration && `${esc(t.duration)} min`,
    t.date && `planned ${esc(dayLabel(t.date))}${t.start ? ` at ${esc(t.start)}` : ''}`,
    t.missed && t.missed.length && `missed ${t.missed.map(d => esc(dayLabel(d))).join(', ')}`,
  ].filter(Boolean).join(' · ');
  return `<div class="task-details">
      ${facts ? `<p class="task-facts">${facts}</p>` : ''}
      ${t.note ? `<p class="task-note">${esc(t.note)}</p>` : '<p class="task-facts">No note yet.</p>'}
      ${subs.length ? `<ul>${subs.map(s => `<li>${esc(s.text)}</li>`).join('')}</ul>` : ''}
      <button type="button" class="pill" ${act('needsEdit', t.id)}>Edit</button>
    </div>`;
}
