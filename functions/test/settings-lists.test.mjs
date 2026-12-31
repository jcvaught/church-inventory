// COH-020 Batch A — Settings list edits and the records that follow a rename.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findEntry, renameTarget, withTarget, renameOnRecord, inUseReason, followLocation } from '../../src/lib/settingsLists.js';

const finish = (list, from) => list.filter(e => e !== from);

test('a rename keeps its place, and both names exist until it finishes', () => {
  const list = ['A', 'Storage', 'Z'];
  const mid = withTarget(list, 'Storage', renameTarget(list, 'Storage', ' Resource Room '));
  assert.deepEqual(mid, ['A', 'Storage', 'Resource Room', 'Z']);
  assert.deepEqual(finish(mid, 'Storage'), ['A', 'Resource Room', 'Z']);
});
test('an interrupted rename can be run again, capitals-only renames included', () => {
  for (const [from, to] of [['Storage', 'Resource Room'], ['facp', 'FACP']]) {
    const mid = withTarget([from, 'Z'], from, renameTarget([from, 'Z'], from, to));
    const target = renameTarget(mid, from, to);
    assert.equal(target, to);
    assert.deepEqual(withTarget(mid, from, target), mid);
    assert.deepEqual(finish(mid, from), [to, 'Z']);
  }
});
test('renaming onto an existing entry uses that entry\'s spelling', () => {
  assert.equal(renameTarget(['Old', 'Security Office'], 'Old', 'security office'), 'Security Office');
  assert.equal(findEntry(['Audio'], ' AUDIO '), 'Audio');
  assert.equal(findEntry(['Audio'], 'audio', 'Audio'), undefined);
});
test('a rename touches only records that carry the entry', () => {
  assert.deepEqual(renameOnRecord('locations', { location: 'A' }, 'A', 'B'), { location: 'B' });
  assert.equal(renameOnRecord('locations', { location: 'a' }, 'A', 'B'), null);
  assert.deepEqual(renameOnRecord('tags', { tags: ['x', 'A', 'B'] }, 'A', 'B'), { tags: ['x', 'B'] });
  assert.equal(renameOnRecord('tags', {}, 'A', 'B'), null);
  assert.equal(renameOnRecord('locations', { location: 'A' }, 'A', 'A'), null);
});
test('a ministry rename follows single names, people lists and managers', () => {
  const go = (record) => renameOnRecord('ministries', record, 'A', 'B');
  assert.deepEqual(go({ ministry: 'A', location: 'A', tags: ['A'] }), { ministry: 'B' });
  assert.deepEqual(go({ ministries: ['A', 'B', 'C'] }), { ministries: ['B', 'C'] });
  assert.deepEqual(go({ managedMinistries: ['C', 'A'] }), { managedMinistries: ['C', 'B'] });
  for (const r of [{}, { ministry: 'a' }, { ministry: null, ministries: null }, { managedMinistries: [] }]) assert.equal(go(r), null);
});
test('an entry in use is refused with the count', () => {
  assert.equal(inUseReason('A', [], []), null);
  const text = inUseReason('A', [{ status: 'Available' }, { status: 'Disposed' }], [{}]);
  assert.match(text, /2 items \(1 retired\) and 1 supply/);
  assert.match(inUseReason('A', [], [{}, {}]), /by 2 supplies,/);
  assert.match(inUseReason('A', [], [], [{ active: true }]), /by 1 person in People Access, .*that record/);
  assert.match(inUseReason('A', [{}], [{}], [{ active: true }, { active: false }]), /by 1 item, 1 supply and 2 people in People Access \(1 archived\),/);
});
test('an open audit follows its items to the renamed location', () => {
  const items = [{ _docId: '1', location: 'New' }, { _docId: '2', location: 'New' }, { _docId: '3', location: 'Other' }];
  assert.equal(followLocation('Old', ['New', 'Other'], items, ['1', '2', '3']), 'New');
  assert.equal(followLocation('Old', ['Old', 'New'], items, ['1']), 'Old');
  assert.equal(followLocation('Old', ['New'], items, []), 'Old');
  assert.equal(followLocation('', ['New'], items, ['1']), '');
});
