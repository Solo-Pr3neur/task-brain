import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} };
const { upgradePayload, defaultDomains } = await import('../js/upgrade.js');
const { state } = await import('../js/state.js');
const D = await import('../js/domains.js');
const { load, getPersistPayload, applyPersistPayload } = await import('../js/storage.js');
const { mergePayloads } = await import('../js/merge.js');
const { getProject } = await import('../js/projects.js');
const { resolveDomainProject, domainFromName } = await import('../js/import-rows.js');

const clone = v => JSON.parse(JSON.stringify(v));
const labels = () => D.allDomains().map(d => d.label);
const BUILT_IN = [
  { id: 'swing-shuffle', name: 'Swing&Shuffle', domains: ['SwingShuffle'], domain: 'SwingShuffle', color: '#7F77DD' },
  { id: 'alfa', name: 'ALFA', domains: ['ALFA'], domain: 'ALFA' },
  { id: 'dorst', name: 'Dorst', domains: ['Dorst'], domain: 'Dorst' },
  { id: 'personal', name: 'Personal', domains: ['Personal'], domain: 'Personal' },
];

test('a new user starts with Work and Personal, and none of the old names', () => {
  store.clear();
  load();
  getProject('x');                                              // creates the starting projects
  assert.deepEqual(labels(), ['Work', 'Personal']);
  assert.deepEqual(state.projects.map(p => p.name).sort(), ['Personal', 'Unassigned']);
  assert.doesNotMatch(JSON.stringify(getPersistPayload()), /alfa|dorst|swing/i);
});

test('someone who used the app without those domains loses the names, not their own work', () => {
  applyPersistPayload({ version: 19, projects: clone(BUILT_IN), customDomains: [{ id: 'garden', label: 'Garden' }],
    tasks: [{ id: 'a', name: 'A', domain: 'garden' }, { id: 'b', name: 'B', domain: 'Personal' }] });
  assert.deepEqual(labels(), ['Personal', 'Garden']);
  assert.deepEqual(state.tasks.map(t => t.domain), ['garden', 'Personal']);
  assert.equal(state.projects.some(p => p.id === 'dorst'), false);
  applyPersistPayload({ version: 19, projects: clone(BUILT_IN), tasks: [] });
  assert.deepEqual(labels(), ['Work', 'Personal'], 'nothing used yet: the new start');
});

const OWNER = { version: 19, projects: clone(BUILT_IN), domainColors: { ALFA: '#112233' },
  yearRhythm: { version: 1, yearStartMonday: '2025-12-29', cycles: [], dayBlocks: [{ id: 'class', name: 'Class', weekdays: [1], startMin: 1140, endMin: 1200, rule: 'event', domain: 'SwingSociety' }] },
  tasks: [{ id: '1', name: 'a', domain: 'Dorst', projectId: 'dorst' }, { id: '2', name: 'b', domain: 'SwingShuffle', done: true },
    { id: '3', name: 'c', domain: 'ALFA' }, { id: '4', name: 'd', domain: 'SoftwareDev' }] };

test('existing plans keep their domains, names, order, colors and projects', () => {
  const before = clone(OWNER);
  applyPersistPayload(OWNER);
  assert.deepEqual(OWNER, before, 'the input is not changed');
  assert.deepEqual(labels(), ['ALFA', 'Swing Society', 'Swing & Shuffle', 'Dorst', 'Dev', 'Personal']);
  assert.deepEqual(state.tasks.map(t => t.domain), ['Dorst', 'SwingShuffle', 'ALFA', 'Dev']);
  assert.equal(D.domainColor('ALFA'), '#112233');
  assert.equal(D.domainColor('SwingSociety'), '#D4537E');
  assert.equal(D.domainColor('Dev'), '#8E5BD8');
  assert.equal(getProject('dorst').name, 'Dorst');
  assert.equal(state.tasks[0].projectId, 'dorst');
  const p = clone(getPersistPayload());
  assert.equal(p.version, 20);
  assert.equal(upgradePayload(p), p, 'a second upgrade does nothing');
  applyPersistPayload(p);
  assert.deepEqual(labels(), ['ALFA', 'Swing Society', 'Swing & Shuffle', 'Dorst', 'Dev', 'Personal']);
});

test('every way the weekly CSV writes a domain still works', () => {
  applyPersistPayload(OWNER);
  for (const [cell, domain, project] of [['ALFA', 'ALFA'], ['alfa', 'ALFA'], ['Dorst', 'Dorst'], ['SwingShuffle', 'SwingShuffle'],
    ['Swing & Shuffle', 'SwingShuffle'], ['swing&shuffle', 'SwingShuffle'], ['Swing Society', 'SwingSociety'], ['SwingBuzz', 'SwingSociety', 'Swing Buzz'],
    ['swing buzz', 'SwingSociety', 'Swing Buzz'], ['SoftwareDev', 'Dev'], ['software dev', 'Dev'], ['dev', 'Dev'], ['Personal', 'Personal'], ['Other', 'Personal']]) {
    const r = resolveDomainProject(cell);
    assert.deepEqual([r.domain, r.project, r.warnings], [domain, project || null, []], cell);
  }
  assert.equal(resolveDomainProject('Beekeeping').unknown, 'Beekeeping');
  assert.equal(domainFromName('Swing Buzz: Bus rental').project, 'Swing Buzz');
  assert.equal(domainFromName('Dev meeting'), null, 'an everyday word is not a domain');
});

test('two devices, one upgraded first: no task loses its domain', () => {
  applyPersistPayload({ ...clone(OWNER), tasks: [{ id: '1', name: 'a', domain: 'Dorst' }] });
  const upgraded = clone(getPersistPayload());
  const other = upgradePayload(clone(OWNER));
  applyPersistPayload(mergePayloads(upgraded, other));
  assert.deepEqual(Object.fromEntries(state.tasks.map(t => [t.id, t.domain])), { 1: 'Dorst', 2: 'SwingShuffle', 3: 'ALFA', 4: 'Dev' });
  // Even a task whose domain is in no list at all keeps it.
  applyPersistPayload({ version: 20, customDomains: defaultDomains(), tasks: [{ id: 'z', name: 'z', domain: 'BookClub' }] });
  assert.equal(state.tasks[0].domain, 'BookClub');
  assert.equal(D.domainLabel('BookClub'), 'Book Club');
});

test('domains can be renamed and added, in any alphabet', () => {
  applyPersistPayload({ version: 20, customDomains: defaultDomains(), tasks: [{ id: 'w', name: 'w', domain: 'Work' }] });
  assert.equal(D.renameDomain('Work', 'Studio'), true);
  assert.equal(D.domainLabel(state.tasks[0].domain), 'Studio');
  assert.equal(resolveDomainProject('Work').domain, 'Work', 'the old name still imports');
  assert.equal(D.renameDomain('Work', 'personal'), false, 'no two with one name');
  assert.equal(D.renameDomain('Work', '  '), false);
  const a = D.addCustomDomain('Семейство'), b = D.addCustomDomain('Здраве');
  assert.ok(a.ok && b.ok && a.id !== b.id);
  assert.equal(resolveDomainProject('семейство').domain, a.id);
  assert.equal(domainFromName('Здраве: зъболекар').domain, b.id);
  applyPersistPayload(clone(getPersistPayload()));
  assert.deepEqual(labels(), ['Studio', 'Personal', 'Семейство', 'Здраве']);
});

const { validateAndBuildItems, commitImportedTasks, csvRowsToItems, parseCsvText } = await import('../js/import-plan.js');
const PLAN = ['Key word,Domain,Priority,Timepressure,allotted time,allotted day,length,sessions,Description',
  'Boss meeting,Dorst,3.0,urgent,Morning,Monday,60.0,1.0,', 'Dorst terms ✕,,,,,,,,', 'Rent bus,Swing Society,2,,,,30,1,',
  'Swing plan,swingsociety,2,,,,30,1,', 'Read,Personal,1,,,,30,1,', ',Ghost,,,,,,,'].join('\n');
const importPlan = () => { const r = validateAndBuildItems(csvRowsToItems(parseCsvText(PLAN))); commitImportedTasks(r.tasks, r.rows); return r; };

test('a new user importing a plan gets its domains, not projects under Personal', () => {
  store.clear();
  applyPersistPayload({ version: 20, customDomains: defaultDomains(), tasks: [] });
  const { rows } = importPlan();
  assert.deepEqual(labels(), ['Work', 'Personal', 'Dorst', 'Swing Society']);
  assert.deepEqual(state.tasks.map(t => D.domainLabel(t.domain)), ['Dorst', 'Dorst', 'Swing Society', 'Swing Society', 'Personal']);
  assert.deepEqual(rows.filter(r => /New domain/.test(r.message)).map(r => r.message), ['New domain added ("Dorst")', 'New domain added ("Swing Society")']);
});

test('that device connecting to the synced plan later does not double the domains', () => {
  const local = clone(getPersistPayload());                       // from the test above: ids dorst, swing-society
  applyPersistPayload(mergePayloads(local, upgradePayload(clone(OWNER))));
  assert.equal(labels().filter(l => l === 'Dorst').length, 1);
  assert.equal(labels().filter(l => l === 'Swing Society').length, 1);
  assert.equal(state.tasks.find(t => t.name === 'Boss meeting').domain, 'Dorst');
  assert.equal(state.tasks.find(t => t.name === 'Rent bus').domain, 'SwingSociety');
  assert.ok(state.projects.every(p => p.domains.every(d => D.allDomains().some(x => x.id === d))));
  const once = clone(getPersistPayload());
  applyPersistPayload(mergePayloads(once, local));
  assert.equal(labels().filter(l => l === 'Dorst').length, 1, 'also after a stale copy comes back');
});

test('a misspelled domain can be merged into the right one', () => {
  applyPersistPayload({ version: 20, customDomains: [...defaultDomains(), { id: 'wrok', label: 'Wrok' }], tasks: [{ id: 'a', name: 'a', domain: 'wrok' }] });
  assert.equal(D.mergeDomain('wrok', 'Work'), true);
  assert.equal(state.tasks[0].domain, 'Work');
  assert.deepEqual(labels(), ['Work', 'Personal']);
  assert.equal(resolveDomainProject('Wrok').domain, 'Work');
  assert.equal(D.mergeDomain('Personal', 'Work'), false, 'Personal always exists');
});
