import { test } from 'node:test';
import assert from 'node:assert/strict';

const fields = {};
globalThis.document = { getElementById: id => fields[id] || null, querySelector: () => null, addEventListener: () => {} };
const q = await import('../js/quick-add.js');
const { state } = await import('../js/state.js');
const { deps } = await import('../js/deps.js');

test('a copied list becomes task names without its bullets, numbers and boxes', () => {
  assert.deepEqual(q.linesToNames('- One\n* Two\n3. Three\n- [ ] Four\n[x] Five\n\n  2026 budget\r\n1-on-1 with Ana'),
    ['One', 'Two', 'Three', 'Four', 'Five', '2026 budget', '1-on-1 with Ana']);
});

test('pasting several lines opens the list box; one line pastes as usual', () => {
  fields['bulk-area'] = { hidden: true };
  fields['bulk-input'] = { value: '', focus() {} };
  fields['bulk-add'] = {};
  let stopped = 0;
  const paste = text => q.addPaste({ preventDefault: () => { stopped++; }, clipboardData: { getData: () => text } });
  paste('just one\n');
  assert.equal(stopped, 0);
  assert.equal(fields['bulk-area'].hidden, true);
  paste('- a\n- b\n- c');
  assert.equal(stopped, 1);
  assert.equal(fields['bulk-area'].hidden, false);
  assert.equal(fields['bulk-add'].textContent, 'Add 3 tasks');
  state.tasks = [];
  deps.save = deps.render = () => {};
  q.importBulk();
  assert.deepEqual(state.tasks.map(t => [t.name, t.triaged]), [['a', false], ['b', false], ['c', false]]);
  assert.equal(fields['bulk-area'].hidden, true);
});
