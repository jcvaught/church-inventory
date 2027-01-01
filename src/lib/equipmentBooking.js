// COH-020 Batch D — are enough units of an item free on the dates someone wants, and what
// happens to a reservation when its units go out or come back.
// The booking form, repeating bookings, equipment held for a room booking and Approve all
// ask equipmentAvailability(). PURE + dependency-free apart from the stock helper.
import { itemLoans, itemStock, wholeUnits } from './itemStock.js';

const HOLDING = ['Pending', 'Approved'];

/** Units a reservation asks for. Missing (older records) means 1. */
export const reservedQty = (res) => wholeUnits(res.quantity) || 1;

/** "Folding chairs × 20", "Projector", or the space's name. */
export function resourceText(res) {
  if (res.resourceType === 'room') return res.roomName || '';
  const qty = reservedQty(res);
  return `${res.itemDesc || ''}${qty > 1 ? ` × ${qty}` : ''}`;
}

const lastDay = (r) => (r.returnDate && r.returnDate > r.eventDate ? r.returnDate : r.eventDate);

/**
 * The tightest day from `from` to `to`: { free, quantity, date, holders }.
 * Loans count until their due date; one that is overdue or has no due date counts for every
 * later day, because nobody knows when it is coming back. Units in repair are not counted:
 * they may be fixed by then, and checkout checks again.
 * `item` needs its `_docId`. `excludeId` = the reservation being decided.
 */
export function equipmentAvailability({ item, from, to, reservations, today, excludeId, statuses = HOLDING }) {
  const { quantity, loans } = itemStock(item);
  const end = to && to > from ? to : from;
  const onLoan = new Set(loans.map(l => l.reservationId).filter(Boolean)); // counted as the loan, not twice
  const booked = (reservations || []).filter(r =>
    r.itemDocId === item._docId && statuses.includes(r.status) &&
    !(r._docId && (r._docId === excludeId || onLoan.has(r._docId))) &&
    r.eventDate <= end && lastDay(r) >= from);
  // Use only rises on a day some booking starts, so no other day can be the tightest.
  const days = [...new Set([from, ...booked.map(r => r.eventDate).filter(d => d > from)])].sort();
  let tightest = null;
  for (const date of days) {
    const holders = [
      ...booked.filter(r => r.eventDate <= date && lastDay(r) >= date).map(r => ({ res: r, qty: reservedQty(r) })),
      ...loans.filter(l => !l.returnDate || l.returnDate < today || l.returnDate >= date).map(l => ({ loan: l, qty: l.qty })),
    ];
    const free = Math.max(0, quantity - holders.reduce((sum, h) => sum + h.qty, 0));
    if (!tightest || free < tightest.free) tightest = { free, quantity, date, holders };
  }
  return tightest;
}

const day = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function holderText({ res, loan, qty }, single, today) {
  const what = single ? 'it' : qty;
  if (loan) {
    const due = !loan.returnDate ? ' with no due date' : loan.returnDate < today ? `, overdue since ${day(loan.returnDate)}` : ` until ${day(loan.returnDate)}`;
    return `${loan.person || 'Someone'} has ${what}${due}`;
  }
  return res.sameSeries ? `another date in this series needs ${what}` : `"${res.eventName}" has ${what} reserved (${res.status})`;
}

/** Why `qty` units cannot be booked, or null when they can. Takes equipmentAvailability()'s arguments. */
export function bookingProblem({ qty, ...args }) {
  const { item, today } = args;
  const name = item.description || 'This item';
  const { free, quantity, date, holders } = equipmentAvailability(args);
  if (qty <= free) return null;
  if (qty > quantity) return `${name}: there ${quantity === 1 ? 'is' : 'are'} only ${quantity}.`;
  const single = quantity === 1;
  const shown = holders.slice(0, 3).map(h => holderText(h, single, today));
  if (holders.length > 3) shown.push(`${holders.length - 3} more`);
  const unknown = holders.some(({ loan }) => loan && (!loan.returnDate || loan.returnDate < today));
  return [
    single ? `${name} is not free on ${day(date)}:` : `${name}: ${free ? `only ${free}` : 'none'} of ${quantity} ${free === 1 ? 'is' : 'are'} free on ${day(date)}:`,
    `${shown.join('; ')}.`,
    unknown && 'Returning it, or changing its due date, opens up later dates.',
  ].filter(Boolean).join(' ');
}

/** The reservation's side of a checkout: { updates } or { error }. `res` = its current record. */
export function reservationCheckedOut(res, qty, now) {
  if (!res) return { error: 'That reservation no longer exists, so nothing was checked out.' };
  if (res.status !== 'Approved') return { error: `This reservation is now ${res.status}, so nothing was checked out.` };
  if (qty > reservedQty(res)) return { error: `Only ${reservedQty(res)} reserved, so ${qty} cannot be checked out from it.` };
  // Taking fewer releases the rest: a Checked Out reservation holds nothing, its loan does.
  return { updates: { status: 'Checked Out', checkedOutAt: now, checkedOutQty: qty } };
}

/** The reservation whose loan just ended, from the item before and after the change; or null. */
export function reservationEnded(prior, updates) {
  if (!updates.loans) return null;
  return itemLoans(prior).find(l => l.reservationId && !updates.loans[l.id])?.reservationId || null;
}

/** How many of a bundle's item can go out now: { need, free, take }. `item` undefined = removed. */
export function bundleLine(entry, item) {
  const need = wholeUnits(entry.qty) || 1;
  const free = item ? itemStock(item).free : 0;
  return { need, free, take: Math.min(need, free) };
}
