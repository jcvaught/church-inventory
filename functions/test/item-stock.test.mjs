// COH-020 Batch C — quantities and partial borrowing. Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemStock, stockBadge, stockBreakdown, hasStatus, overdueLoans, wholeUnits } from '../../src/lib/itemStock.js';
import { transitionItem } from '../../src/lib/itemTransitions.js';
import { averageDaysOut, checkoutCounts } from '../../src/lib/itemUsage.js';

const act = (item, action, data) => {
  const { updates, error } = transitionItem(item, action, data);
  assert.equal(error, undefined, `${action}: ${error}`);
  return { ...item, ...updates };
};
const refuse = (item, action, data, why) => assert.match(transitionItem(item, action, data).error || '(allowed)', why);
const chairs = { itemId: 'CHA-1', quantity: 44, status: 'Available', condition: 'Good' };
const lent = () => {
  const a = act(chairs, 'check_out', { loanId: 'l1', person: 'Alice', qty: 10, date: '2027-01-02', returnDate: '2027-01-09', purpose: 'Retreat' });
  return act(a, 'check_out', { loanId: 'l2', person: 'Bob', qty: 5, date: '2027-01-03', returnDate: '2027-01-05' });
};

test('older records read as one: no quantity, whole-item loan, whole-item repair', () => {
  assert.deepEqual([itemStock({}).quantity, itemStock({}).free], [1, 1]);
  assert.deepEqual([itemStock({ status: 'Checked Out', quantity: 4, assignedTo: 'A' }).loaned, itemStock({ status: 'Checked Out', quantity: 4 }).free], [4, 0]);
  assert.deepEqual([itemStock({ status: 'Under Repair', quantity: 3 }).repairQty, itemStock({ status: 'Disposed', quantity: 3 }).free], [3, 0]);
});
test('two people borrow from one record; the older fields summarise both', () => {
  const i = lent();
  const { free, loaned } = itemStock(i);
  assert.deepEqual([free, loaned], [29, 15]);
  assert.equal(i.status, 'Checked Out');
  assert.equal(i.assignedTo, 'Alice (10), Bob (5)');
  assert.equal(i.expectedReturn, '2027-01-05'); // the earliest due date
  assert.equal(act(i, 'check_out', { loanId: 'l3', person: 'Cam', date: '2026-12-30' }).checkOutDate, '2026-12-30');
  assert.equal(i.checkOutDate, '2027-01-02'); assert.equal(i.checkOutPurpose, 'Retreat');
  refuse(i, 'check_out', { person: 'Cam', qty: 30 }, /^Only 29 of 44 are free\.$/);
  for (const qty of [0, -1, 1.5, '', 'x', null]) refuse(i, 'check_out', { person: 'Cam', qty }, /whole number/);
});
test('stock follows `loans`, never a status an old tab wrote', () => {
  const i = { ...lent(), status: 'Available', assignedTo: '' };
  assert.equal(itemStock(i).loaned, 15);
  assert.equal(stockBadge({ ...i, quantity: 15 }).status, 'Checked Out');
  assert.equal(stockBadge({ quantity: 1, loans: {}, status: 'Checked Out' }).label, 'Available');
});
test('part of a loan comes back; only the damaged ones go to repair', () => {
  const i = act(lent(), 'return', { loanId: 'l1', qty: 4, damaged: 1 });
  const { loaned, repairQty, free, loans } = itemStock(i);
  assert.deepEqual([loaned, repairQty, free, loans[0].qty], [11, 1, 32, 6]);
  assert.equal(i.condition, 'Good'); assert.equal(i.repairIssue, 'Returned damaged');
  refuse(i, 'return', { loanId: 'l1', qty: 7 }, /Alice has 6, so 7/);
  refuse(i, 'return', { loanId: 'l1', qty: 2, damaged: 3 }, /cannot be damaged/);
  refuse(i, 'return', { qty: 1 }, /Choose whose/);
  refuse(act(i, 'return', { loanId: 'l1' }), 'return', { loanId: 'l1' }, /already been returned/);
});
test('the condition changes for a single item, or once every unit is back', () => {
  const one = act(lent(), 'return', { loanId: 'l1', condition: 'Poor' });
  assert.equal(one.condition, 'Good');
  assert.equal(act(one, 'return', { loanId: 'l2', condition: 'Poor' }).condition, 'Poor');
  assert.equal(act(one, 'return', { loanId: 'l2', condition: 'Damaged' }).condition, 'Good'); // 5 damaged, not all 44
  const broken = act(one, 'repair', { qty: 1, issue: 'x' });
  assert.equal(act(broken, 'return', { loanId: 'l2', condition: 'Poor' }).condition, 'Good'); // one is still in repair
  assert.equal(act({ status: 'Checked Out' }, 'return', { condition: 'Damaged' }).condition, 'Damaged');
});
test('repair: some units, a shared note kept until the last is repaired', () => {
  let i = act(lent(), 'repair', { qty: 3, issue: 'Bent legs' });
  assert.equal(itemStock(i).free, 26); assert.equal(i.status, 'Checked Out');
  i = act(i, 'return', { loanId: 'l2', damaged: 2 });
  assert.equal(i.repairIssue, 'Bent legs'); // a damaged return does not overwrite the note
  refuse(i, 'repaired', { qty: 6 }, /Only 5 are in repair/);
  i = act(i, 'repaired', { qty: 4 });
  assert.equal(i.repairIssue, 'Bent legs');
  i = act(i, 'repaired', { qty: 1 });
  assert.equal(i.repairIssue, ''); refuse(i, 'repaired', {}, /no longer under repair/);
  assert.equal(act({ quantity: 2 }, 'repair', { qty: 2, issue: 'x' }).status, 'Under Repair');
});
test('retiring part lowers the quantity and can be undone', () => {
  const i = act(lent(), 'retire', { qty: 4 });
  assert.deepEqual([i.quantity, itemStock(i).free, i.status], [40, 25, 'Checked Out']);
  assert.equal(act(i, 'unretire', { qty: 4 }).quantity, 44);
  refuse(lent(), 'retire', { qty: 30 }, /Only 29/);
  refuse(chairs, 'retire', { qty: 44 }, /only 44 now/); // never turns into retiring the whole record
  refuse(chairs, 'retire', { expected: 40 }, /changed to 44/);
  refuse(lent(), 'retire', {}, /Alice and Bob have this item/);
});
test('retiring and restoring the whole record keeps the quantity and its repairs', () => {
  const broken = act(chairs, 'repair', { qty: 3, issue: 'Bent' });
  const gone = act(broken, 'retire', { reason: 'Broken', date: 'd', userId: 'u', expected: 44 });
  assert.deepEqual([gone.status, gone.quantity, gone.repairQty], ['Disposed', 44, 0]);
  const back = act(gone, 'unretire', { prior: broken });
  assert.deepEqual([back.status, back.repairQty, back.repairIssue], ['Available', 3, 'Bent']);
  assert.equal(itemStock(act(gone, 'unretire', {})).free, 44);
  refuse(gone, 'unretire', { qty: 2 }, /retired since/);
});
test('quantity cannot go below what is out, nor overwrite a newer one', () => {
  refuse(lent(), 'set_quantity', { quantity: 14, from: 44 }, /15 are checked out or in repair/);
  refuse(lent(), 'set_quantity', { quantity: 50, from: 40 }, /changed the quantity to 44/);
  assert.equal(itemStock(act(lent(), 'set_quantity', { quantity: 15, from: 44 })).free, 0);
  // A single item on loan that becomes several keeps its one loan of one.
  const more = act({ status: 'Checked Out', assignedTo: 'Alice' }, 'set_quantity', { quantity: 3, from: 1 });
  assert.deepEqual([itemStock(more).loaned, itemStock(more).free, more.assignedTo], [1, 2, 'Alice (1)']);
});
test('a due date moves for one loan; the item cannot be moved or deleted while out', () => {
  const i = act(lent(), 'set_due', { loanId: 'l2', returnDate: '2027-02-01' });
  assert.equal(i.expectedReturn, '2027-01-09');
  refuse(i, 'set_due', { loanId: 'l2', returnDate: '2027-01-01' }, /cannot be before/);
  refuse(i, 'set_due', { loanId: 'l2', returnDate: '2027-03-01', from: '2027-01-05' }, /changed the due date to 2027-02-01/);
  refuse(i, 'set_due', { loanId: 'nope', returnDate: '' }, /already been returned/);
  for (const a of ['move', 'delete']) {
    refuse(i, a, {}, /Alice and Bob have this item/);
    refuse(act(chairs, 'repair', { qty: 2, issue: 'x' }), a, {}, /2 are under repair/);
    assert.ok(transitionItem(chairs, a).updates);
  }
  assert.ok(transitionItem({ status: 'Disposed' }, 'delete').updates);
});
test('nothing writes undefined, which Firestore rejects, inside loans either', () => {
  const clean = (v) => JSON.stringify(v, (k, x) => (x === undefined ? 'UNDEFINED' : x));
  for (const [i, a, d] of [[{}, 'check_out', { loanId: 'x', person: 'B' }], [lent(), 'return', { loanId: 'l1', qty: 1 }], [{ status: 'Checked Out' }, 'set_due', { loanId: 'legacy' }], [chairs, 'retire', { qty: 1 }]]) {
    assert.ok(!clean(transitionItem(i, a, d).updates).includes('UNDEFINED'), a);
  }
});
test('status filters overlap, and labels say how many are free', () => {
  const i = act(lent(), 'repair', { qty: 5, issue: 'x' });
  assert.deepEqual(['Available', 'Checked Out', 'Under Repair', 'In Use'].map(s => hasStatus(i, s)), [true, true, true, false]);
  assert.deepEqual(['Checked Out', 'In Use'].map(s => hasStatus({ status: 'In Use' }, s)), [false, true]);
  assert.equal(stockBadge(i).label, '24 of 44 available'); assert.equal(stockBreakdown(i), '24 free, 15 checked out, 5 in repair');
  assert.equal(stockBadge({}).label, 'Available');
  assert.deepEqual(overdueLoans(i, '2027-01-06').map(l => l.person), ['Bob']);
  assert.deepEqual(['3', 3, '3.5', 0, '', null].map(wholeUnits), [3, 3, null, null, null, null]);
});
test('days out pair by loan, not by whoever borrowed last', () => {
  const row = (action, day, loanId) => ({ action, itemId: 'C', timestamp: `2027-01-${day}T00:00:00Z`, details: { loanId } });
  const log = [row('check_out', '01', 'a'), row('check_out', '09', 'b'), row('return', '11', 'a'), row('return', '12', 'gone')];
  assert.equal(averageDaysOut(log).C, 10);
  assert.equal(averageDaysOut([row('check_out', '01'), row('return', '04', 'legacy')]).C, 3);
  assert.deepEqual(checkoutCounts(log), { C: 2 });
});
test('retiring from repair takes the broken units, not the free ones, and can be undone', () => {
  const i = act(lent(), 'repair', { qty: 2, issue: 'Bent', handler: 'Sam' }); // 27 free, 15 out, 2 in repair
  const one = act(i, 'retire', { qty: 1, fromRepair: true });
  assert.deepEqual([one.quantity, itemStock(one).free, one.repairQty, one.repairIssue], [43, 27, 1, 'Bent']);
  const both = act(i, 'retire', { qty: 2, fromRepair: true });
  assert.deepEqual([both.quantity, itemStock(both).free, both.repairQty, both.repairIssue], [42, 27, 0, '']);
  const back = act(both, 'unretire', { qty: 2, fromRepair: true, prior: i });
  assert.deepEqual([back.quantity, itemStock(back).free, back.repairQty, back.repairIssue, back.repairHandler], [44, 27, 2, 'Bent', 'Sam']);
  refuse(i, 'retire', { qty: 3, fromRepair: true }, /Only 2 are in repair/);
  refuse(lent(), 'retire', { qty: 1, fromRepair: true }, /None are in repair any more/);
  // Both of two in repair, in the older record shape.
  const last = act({ quantity: 2, status: 'Under Repair', repairIssue: 'x' }, 'retire', { qty: 1, fromRepair: true });
  assert.deepEqual([last.quantity, last.repairQty, last.status, last.repairIssue], [1, 1, 'Under Repair', 'x']);
});
test('a row with no server time yet does not count toward days out', () => {
  const log = [{ action: 'check_out', itemId: 'C', timestamp: '2027-01-01T00:00:00Z', details: { loanId: 'a' } }, { action: 'return', itemId: 'C', timestamp: null, details: { loanId: 'a' } }];
  assert.deepEqual(averageDaysOut(log), {});
  assert.deepEqual(averageDaysOut([{ ...log[0], timestamp: null }, { ...log[1], timestamp: '2027-01-03T00:00:00Z' }]), {});
});
