// COH-020 Batch D — reserving several of one item, and bundles of several. Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bookingProblem, bundleLine, equipmentAvailability, reservationCheckedOut, reservationEnded, reservedQty, resourceText,
} from '../../src/lib/equipmentBooking.js';
import { transitionItem } from '../../src/lib/itemTransitions.js';
import { seriesDates } from '../../src/utils/date.js';

const today = '2027-01-10';
const chairs = { _docId: 'C', description: 'Chairs', quantity: 44, status: 'Available' };
const projector = { _docId: 'P', description: 'Projector', status: 'Available' };
const res = (id, eventDate, returnDate, quantity, over) => ({ _docId: id, itemDocId: 'C', eventName: id, status: 'Approved', eventDate, returnDate, quantity, ...over });
const loan = (item, over) => {
  const { updates, error } = transitionItem(item, 'check_out', { loanId: 'l1', person: 'Alice', qty: 1, date: '2027-01-08', ...over });
  assert.equal(error, undefined);
  return { ...item, ...updates };
};
const free = (args) => equipmentAvailability({ item: chairs, reservations: [], today, ...args }).free;

test('units are counted by day: bookings on different days of the range do not add up', () => {
  const reservations = [res('a', '2027-02-01', '2027-02-02', 30), res('b', '2027-02-03', '', 30)];
  assert.equal(free({ from: '2027-02-01', to: '2027-02-03', reservations }), 14);
  assert.equal(free({ from: '2027-02-02', to: '2027-02-02', reservations: [...reservations, res('c', '2027-02-02', '2027-02-03', 10)] }), 4);
  assert.equal(free({ from: '2027-02-04', reservations }), 44);
  // the tight day is in the middle of the range, where two bookings overlap
  const mid = equipmentAvailability({ item: chairs, today, from: '2027-02-01', to: '2027-02-09', reservations: [res('a', '2027-02-02', '2027-02-05', 20), res('b', '2027-02-05', '2027-02-07', 20)] });
  assert.deepEqual([mid.free, mid.date], [4, '2027-02-05']);
});
test('only this item, and only Pending or Approved, hold units; a missing quantity is 1', () => {
  const reservations = [
    res('a', '2027-02-01', '', undefined), res('b', '2027-02-01', '', 5, { status: 'Pending' }),
    ...['Denied', 'Cancelled', 'Returned', 'Checked Out'].map(status => res(status, '2027-02-01', '', 9, { status })),
    res('other', '2027-02-01', '', 9, { itemDocId: 'X' }),
  ];
  assert.equal(free({ from: '2027-02-01', reservations }), 38);
  assert.equal(free({ from: '2027-02-01', reservations, excludeId: 'b' }), 43);
  assert.equal(free({ from: '2027-02-01', reservations, statuses: ['Approved'] }), 43); // what Approve asks
});
test('a loan counts through its due date; overdue or undated ones count for good', () => {
  const at = (returnDate, from) => free({ item: loan(chairs, { qty: 10, returnDate }), from });
  assert.deepEqual([at('2027-01-15', '2027-01-15'), at('2027-01-15', '2027-01-16')], [34, 44]);
  assert.equal(at(today, '2027-01-11'), 44);           // due today is not overdue
  assert.equal(at('2027-01-09', '2028-06-01'), 34);    // overdue
  assert.equal(at('', '2028-06-01'), 34);
});
test('a loan made from a reservation is counted once', () => {
  const item = loan(chairs, { qty: 20, returnDate: '2027-02-01', reservationId: 'a' });
  assert.equal(free({ item, from: '2027-02-01', reservations: [res('a', '2027-02-01', '', 20)] }), 24);
});
test('the refusal says how many are free, on which day, and who has the rest', () => {
  const item = loan(chairs, { qty: 12, returnDate: '2027-01-09' });
  const why = bookingProblem({ item, qty: 20, from: '2027-02-01', today, reservations: [res('Youth', '2027-02-01', '', 20, { status: 'Pending' })] });
  assert.equal(why, 'Chairs: only 12 of 44 are free on Feb 1, 2027: "Youth" has 20 reserved (Pending); Alice has 12, overdue since Jan 9, 2027. Returning it, or changing its due date, opens up later dates.');
  assert.equal(bookingProblem({ item, qty: 12, from: '2027-02-01', today, reservations: [res('Youth', '2027-02-01', '', 20)] }), null);
  assert.match(bookingProblem({ item: chairs, qty: 45, from: '2027-02-01', today, reservations: [] }), /there are only 44/);
  const one = { item: projector, qty: 1, from: '2027-02-01', today };
  assert.equal(bookingProblem({ ...one, reservations: [] }), null);
  assert.equal(bookingProblem({ ...one, reservations: [res('Gala', '2027-02-01', '', 1, { itemDocId: 'P' })] }), 'Projector is not free on Feb 1, 2027: "Gala" has it reserved (Approved).');
});
test('a checkout closes the reservation; only an approved one, and never for more than reserved', () => {
  assert.deepEqual(reservationCheckedOut(res('a', '', '', 20), 12, 'NOW').updates, { status: 'Checked Out', checkedOutAt: 'NOW', checkedOutQty: 12 });
  for (const status of ['Pending', 'Cancelled', 'Checked Out', 'Returned']) assert.match(reservationCheckedOut({ status }, 1).error, new RegExp(`now ${status}`));
  assert.match(reservationCheckedOut(res('a', '', '', 20), 21).error, /Only 20 reserved/);
  assert.match(reservationCheckedOut(null, 1).error, /no longer exists/);
});
test('a reservation ends when the last unit of its loan is back, not before', () => {
  const item = loan(loan(chairs, { qty: 20, reservationId: 'a' }), { loanId: 'l2', person: 'Bob', qty: 2 });
  const back = (from, data) => transitionItem(from, 'return', data).updates;
  const part = back(item, { loanId: 'l1', qty: 15 });
  assert.equal(reservationEnded(item, part), null);
  assert.equal(reservationEnded({ ...item, ...part }, back({ ...item, ...part }, { loanId: 'l1', damaged: 2 })), 'a');
  assert.equal(reservationEnded(item, back(item, { loanId: 'l2' })), null); // Bob's was not from a reservation
});
test('resource text and quantities for old and new records', () => {
  assert.deepEqual([reservedQty({}), reservedQty({ quantity: 7 })], [1, 7]);
  assert.equal(resourceText({ itemDesc: 'Chairs', quantity: 20 }), 'Chairs × 20');
  assert.equal(resourceText({ itemDesc: 'Projector' }), 'Projector');
  assert.equal(resourceText({ resourceType: 'room', roomName: 'Gym' }), 'Gym');
});
test('a bundle takes what is there, up to what it wants', () => {
  assert.deepEqual(bundleLine({ qty: 20 }, loan(chairs, { qty: 30 })), { need: 20, free: 14, take: 14 });
  assert.deepEqual(bundleLine({}, chairs), { need: 1, free: 44, take: 1 });
  assert.deepEqual(bundleLine({ qty: 3 }, undefined), { need: 3, free: 0, take: 0 });
});
test('series keep their length in days across clock changes', () => {
  // 2026: US clocks go back on Nov 1.
  assert.deepEqual(seriesDates('2026-10-25', '2026-10-26', 'weekly', '2026-11-08').map(d => d.returnDate), ['2026-10-26', '2026-11-02', '2026-11-09']);
  assert.deepEqual(seriesDates('2026-10-31', '2026-11-02', 'weekly', '2026-11-07')[1], { eventDate: '2026-11-07', returnDate: '2026-11-09' });
  assert.equal(seriesDates('2026-10-25', '', 'weekly', '2026-11-01')[1].returnDate, '');
});
