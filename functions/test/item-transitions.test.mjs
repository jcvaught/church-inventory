// COH-018 — an item's status changes are decided from its current record.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transitionItem, parseMinQuantity, isRowForRecord, mergeHistory } from '../../src/lib/itemTransitions.js';

const out = { itemId: 'MIC-1', status: 'Checked Out', assignedTo: 'Alice', checkOutDate: '2026-12-01', expectedReturn: '2026-12-09', checkOutPurpose: 'Retreat' };

test('a second checkout is refused and names who has it', () => {
  assert.deepEqual(transitionItem(out, 'check_out', { person: 'Bob' }), { error: 'Alice already has this item.' });
});
test('only an available item (or one with no status) can be checked out', () => {
  for (const status of ['In Use', 'Under Repair', 'Disposed']) assert.ok(transitionItem({ status }, 'check_out', { person: 'B' }).error, status);
  assert.equal(transitionItem({}, 'check_out', { person: 'B', purpose: 'P' }).updates.checkOutPurpose, 'P');
});
test('a stale return cannot act on a returned, repaired or retired item', () => {
  for (const status of ['Available', 'Under Repair', 'Disposed']) assert.ok(transitionItem({ status }, 'return', { condition: 'Good' }).error, status);
});
test('return clears every checkout field; damaged goes to repair', () => {
  const good = transitionItem(out, 'return', { condition: 'Fair' }).updates;
  assert.deepEqual(good, { status: 'Available', assignedTo: '', checkOutDate: '', expectedReturn: '', checkOutPurpose: '', condition: 'Fair' });
  const bad = transitionItem(out, 'return', { condition: 'Damaged' }).updates;
  assert.equal(bad.status, 'Under Repair'); assert.equal(bad.repairIssue, 'Returned damaged'); assert.equal(bad.assignedTo, '');
});
test('repaired resets only a Damaged condition', () => {
  assert.equal(transitionItem({ status: 'Under Repair', condition: 'Damaged' }, 'repaired').updates.condition, 'Good');
  assert.equal('condition' in transitionItem({ status: 'Under Repair', condition: 'Fair' }, 'repaired').updates, false);
  assert.ok(transitionItem({ status: 'Available' }, 'repaired').error);
});
test('retire clears the checkout; undo restores it and removes the retired fields', () => {
  const r = transitionItem(out, 'retire', { reason: 'Lost', date: '2026-12-24', userId: 'u' }).updates;
  assert.equal(r.assignedTo, '');
  const u = transitionItem({ ...out, ...r }, 'unretire', { prior: out }).updates;
  assert.equal(u.status, 'Checked Out'); assert.equal(u.assignedTo, 'Alice'); assert.equal(u.checkOutPurpose, 'Retreat'); assert.equal(u.disposedReason, null);
  assert.ok(transitionItem(out, 'unretire', { prior: out }).error);
});
test('retiring an item under repair clears the repair; undo restores it', () => {
  const inRepair = { status: 'Under Repair', repairIssue: 'Cracked', repairHandler: 'Sam' };
  const r = transitionItem(inRepair, 'retire', { reason: 'Broken', date: 'd', userId: 'u' }).updates;
  assert.equal(r.repairIssue, '');
  const u = transitionItem({ ...inRepair, ...r }, 'unretire', { prior: inRepair }).updates;
  assert.equal(u.status, 'Under Repair'); assert.equal(u.repairIssue, 'Cracked');
});
test('no transition writes undefined, which Firestore rejects', () => {
  const cases = [[{}, 'check_out', { person: 'B' }], [out, 'return', { condition: 'Good' }], [{}, 'repair', { issue: 'x' }], [{}, 'retire', { reason: 'a', date: 'b', userId: 'c' }], [{ status: 'Disposed' }, 'unretire', { prior: {} }]];
  for (const [item, action, data] of cases) assert.ok(!Object.values(transitionItem(item, action, data).updates).includes(undefined), action);
});
test('a checked-out item cannot be moved; a missing item is reported', () => {
  assert.match(transitionItem(out, 'move').error, /Return it before moving/);
  for (const status of ['Under Repair', 'Disposed']) assert.ok(transitionItem({ status }, 'move').error, status);
  assert.ok(transitionItem({ status: 'Available' }, 'move').updates);
  assert.ok(transitionItem(null, 'return', {}).error);
});
test('minimum stock keeps 0 and falls back to 5 only when blank or invalid', () => {
  assert.deepEqual(['0', 0, '7', '', null, undefined, 'x', '-1'].map(parseMinQuantity), [0, 0, 7, 5, 5, 5, 5, 5]);
});
test('history follows the document; a reused display id does not leak in', () => {
  assert.equal(isRowForRecord({ recordDocId: 'a', itemId: 'OLD' }, 'a', 'NEW'), true);
  assert.equal(isRowForRecord({ recordDocId: 'b', itemId: 'NEW' }, 'a', 'NEW'), false);
  assert.equal(isRowForRecord({ itemId: 'NEW' }, 'a', 'NEW'), true);
  const old = { itemId: 'NEW', timestamp: '2026-01-01T00:00:00.000Z' };
  assert.equal(isRowForRecord(old, 'a', 'NEW', '2026-06-01T00:00:00.000Z'), false);
  assert.equal(isRowForRecord(old, 'a', 'NEW', '2025-06-01T00:00:00.000Z'), true);
  assert.equal(isRowForRecord(old, 'a', 'NEW', undefined), true);
  const rows = mergeHistory([{ _docId: '1', timestamp: '2026-01-01' }, { _docId: '2', timestamp: '2026-02-01' }], [{ _docId: '1', timestamp: '2026-01-01' }, { _docId: '3', timestamp: null }]);
  assert.deepEqual(rows.map(r => r._docId), ['3', '2', '1']);
});
