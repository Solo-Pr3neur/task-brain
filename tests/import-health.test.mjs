import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => null };
const { state } = await import('../js/state.js');
const { importHealth } = await import('../js/import-plan.js');

test('import accuracy survives an import record without taskIds', () => {
  state.tasks = [];
  state.imports = [
    { id: 'x', from: 'w1', at: '2026-10-05T00:00:00Z' },
    { id: 'y', from: 'w2', at: '2026-10-06T00:00:00Z', taskIds: 'oops' },
  ];
  assert.deepEqual(importHealth().map(r => [r.count, r.fixed, r.deleted]), [[0, 0, 0], [0, 0, 0]]);
});

test('the import week can be stepped, and an import lands in it', async () => {
  const { weekMondayForImport, importWeekStep, defaultImportMonday, validateAndBuildItems } = await import('../js/import-plan.js');
  const start = defaultImportMonday().getTime();
  assert.equal(weekMondayForImport().getTime(), start);
  importWeekStep(1);
  const next = weekMondayForImport();
  assert.equal(Math.round((next.getTime() - start) / 86400000), 7);
  const { tasks } = validateAndBuildItems([{ name: 'X', domain: 'Personal', weekday: 'monday', slot: 'morning', _row: 1 }]);
  assert.equal(new Date(`${tasks[0].date}T00:00:00`).getTime(), next.getTime());
  importWeekStep(-1);
  assert.equal(weekMondayForImport().getTime(), start);
});
