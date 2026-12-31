// COH-018 / COH-020 — what may happen to an inventory item, decided from its CURRENT record.
// The store runs this inside a transaction, so two people acting on the same item
// cannot take the same units: the second one gets the reason instead.
// Works in units (lib/itemStock.js). PURE. Returns { updates } or { error }.
import { itemStock, summaryOf, wholeUnits } from './itemStock.js';

const CLEAR_REPAIR = { repairIssue: '', repairHandler: '', repairExpectedDate: '' };
const RETIRED_FIELDS = ['disposedReason', 'disposedDate', 'disposedBy', 'disposedNotes', 'recoveryValue'];

const are = (n) => (n === 1 ? 'is' : 'are');
const holders = (loans) => {
  const names = [...new Set(loans.map(l => l.person || 'Someone'))];
  return `${names.join(names.length === 2 ? ' and ' : ', ')} ${names.length === 1 ? 'has' : 'have'}`;
};

/** Why there are not enough free units. */
function notFree(item, { quantity, free, loans, repairQty }) {
  if (item.status === 'Disposed') return 'This item has been retired.';
  if (quantity > 1) return free ? `Only ${free} of ${quantity} ${are(free)} free.` : `None of the ${quantity} are free right now.`;
  if (loans.length) return loans[0].person ? `${loans[0].person} already has this item.` : 'This item is already checked out.';
  return repairQty ? 'This item is under repair.' : 'This item is not free.';
}

export function transitionItem(item, action, data = {}) {
  if (!item) return { error: 'That item no longer exists.' };
  const no = (error) => ({ error });
  const stock = itemStock(item);
  const { quantity, loans, repairQty, free } = stock;
  const retired = item.status === 'Disposed';
  // A missing count means one; an unusable one is refused, never guessed.
  const units = (value, missing) => (value === undefined ? missing : wholeUnits(value));
  const BAD_COUNT = 'Enter a whole number of 1 or more.';

  switch (action) {
    case 'check_out': {
      const qty = units(data.qty, 1);
      if (!qty) return no(BAD_COUNT);
      if (qty > free) return no(notFree(item, stock));
      const loan = {
        id: data.loanId, person: data.person, qty, date: data.date || '', returnDate: data.returnDate || '',
        purpose: data.purpose || '', ministry: data.ministry || '', reservationId: data.reservationId || null, by: data.by || '',
      };
      return { updates: summaryOf(quantity, [...loans, loan], repairQty) };
    }
    case 'return': {
      if (retired) return no('This item has been retired.');
      if (!data.loanId && loans.length > 1) return no('Several people have this item. Choose whose is coming back.');
      const loan = data.loanId ? loans.find(l => l.id === data.loanId) : loans[0];
      if (!loan) return no(quantity === 1 && repairQty ? 'This item is under repair.' : 'This item has already been returned.');
      const qty = units(data.qty, loan.qty);
      if (!qty) return no(BAD_COUNT);
      if (qty > loan.qty) return no(`${loan.person || 'This person'} has ${loan.qty}, so ${qty} cannot come back.`);
      // Owner decision 2026-12-24: a damaged return goes to repair, not back on the shelf.
      const damaged = data.damaged ?? (data.condition === 'Damaged' ? qty : 0);
      if (!Number.isSafeInteger(damaged) || damaged < 0) return no('The damaged count must be 0 or more.');
      if (damaged > qty) return no(`Only ${qty} ${are(qty)} coming back, so ${damaged} cannot be damaged.`);
      const left = loans.flatMap(l => (l.id !== loan.id ? [l] : l.qty > qty ? [{ ...l, qty: l.qty - qty }] : []));
      // The record has one condition. A few units coming back say nothing about the rest,
      // so it changes only for a single item, or once every unit is back.
      const condition = quantity === 1 || (!left.length && !repairQty && !damaged) ? data.condition : null;
      return { updates: {
        ...summaryOf(quantity, left, repairQty + damaged),
        ...(damaged && !repairQty && { ...CLEAR_REPAIR, repairIssue: 'Returned damaged' }),
        ...(condition && { condition }),
      } };
    }
    case 'set_due': {
      const loan = loans.find(l => l.id === data.loanId);
      if (!loan) return no('This item has already been returned.');
      const returnDate = data.returnDate || '';
      // `from` = the due date the form opened with.
      if (data.from !== undefined && data.from !== loan.returnDate) return no(`Someone changed the due date to ${loan.returnDate || 'none'} while this was open, so nothing was saved. Close this and try again.`);
      if (returnDate && loan.date && returnDate < loan.date) return no(`The due date cannot be before it was checked out (${loan.date}).`);
      return { updates: summaryOf(quantity, loans.map(l => (l === loan ? { ...l, returnDate } : l)), repairQty) };
    }
    case 'repair': {
      const qty = units(data.qty, 1);
      if (!qty) return no(BAD_COUNT);
      if (qty > free) return no(notFree(item, stock));
      return { updates: {
        ...summaryOf(quantity, loans, repairQty + qty),
        repairIssue: data.issue, repairHandler: data.handler || '', repairExpectedDate: data.expectedDate || '',
      } };
    }
    case 'repaired': {
      if (!repairQty) return no('This item is no longer under repair.');
      const qty = units(data.qty, repairQty);
      if (!qty) return no(BAD_COUNT);
      if (qty > repairQty) return no(`Only ${repairQty} ${are(repairQty)} in repair.`);
      const done = qty === repairQty;
      return { updates: {
        ...summaryOf(quantity, loans, repairQty - qty),
        ...(done && CLEAR_REPAIR),
        // A repaired item is no longer "Damaged"; any other condition is left alone.
        ...(done && item.condition === 'Damaged' && { condition: 'Good' }),
      } };
    }
    // `qty` = retire that many of several, from the free ones or (`fromRepair`) from those
    // in repair. Without it the whole record is retired;
    // `expected` is then the quantity the person saw.
    case 'retire': {
      if (retired) return no('This item has already been retired.');
      if (data.qty !== undefined) {
        const qty = wholeUnits(data.qty);
        if (!qty) return no(BAD_COUNT);
        if (qty >= quantity) return no(`There ${are(quantity)} only ${quantity} now, so nothing was retired. Check the number and try again.`);
        if (!data.fromRepair) {
          if (qty > free) return no(notFree(item, stock));
          return { updates: { quantity: quantity - qty, ...summaryOf(quantity - qty, loans, repairQty) } };
        }
        if (!repairQty) return no('None are in repair any more, so nothing was retired. Close this and try again.');
        if (qty > repairQty) return no(`Only ${repairQty} ${are(repairQty)} in repair.`);
        return { updates: {
          quantity: quantity - qty, ...summaryOf(quantity - qty, loans, repairQty - qty),
          ...(qty === repairQty && CLEAR_REPAIR),
        } };
      }
      if (loans.length) return no(`${holders(loans)} this item. Return it before retiring it.`);
      if (data.expected !== undefined && data.expected !== quantity) return no(`The quantity changed to ${quantity}, so nothing was retired. Check the number and try again.`);
      return { updates: {
        ...summaryOf(quantity, [], 0), ...CLEAR_REPAIR, status: 'Disposed',
        disposedReason: data.reason, disposedDate: data.date, disposedBy: data.userId,
        disposedNotes: data.notes || '', recoveryValue: data.recoveryValue || null,
      } };
    }
    // Undo of retiring part (`qty`, with `fromRepair` as it was retired), or of the whole
    // record. `prior` = the record before it.
    case 'unretire': {
      if (data.qty !== undefined) {
        if (retired) return no('This item has been retired since, so the number was not changed.');
        const back = quantity + data.qty;
        if (!data.fromRepair) return { updates: { quantity: back, ...summaryOf(back, loans, repairQty) } };
        return { updates: {
          quantity: back, ...summaryOf(back, loans, repairQty + data.qty),
          // The repair note went with the last unit; one written since is kept.
          ...(!repairQty && Object.fromEntries(Object.keys(CLEAR_REPAIR).map(k => [k, data.prior?.[k] ?? '']))),
        } };
      }
      if (!retired) return no('This item is no longer retired.');
      const prior = data.prior || {};
      return { updates: {
        ...summaryOf(quantity, [], Math.min(quantity, itemStock(prior).repairQty)),
        ...Object.fromEntries(Object.keys(CLEAR_REPAIR).map(k => [k, prior[k] ?? ''])),
        ...Object.fromEntries(RETIRED_FIELDS.map(k => [k, null])),
      } };
    }
    // `from` = the quantity the form opened with.
    case 'set_quantity': {
      if (retired) return no('This item has been retired. Restore it first.');
      const next = wholeUnits(data.quantity);
      if (!next) return no('The quantity must be a whole number of 1 or more.');
      if (data.from !== undefined && data.from !== quantity) return no(`Someone changed the quantity to ${quantity} while this was open, so nothing was saved. Close this and open Edit again.`);
      const held = stock.loaned + repairQty;
      if (next < held) return no(`${held} ${are(held)} checked out or in repair, so the quantity cannot be ${next}.`);
      return { updates: { quantity: next, ...summaryOf(next, loans, repairQty) } };
    }
    // Both remove the item, so a loan or repair on it would be lost.
    case 'move':
    case 'delete': {
      const doing = action === 'move' ? 'moving' : 'deleting';
      if (loans.length) return no(`${holders(loans)} this item. Return it before ${doing} it.`);
      if (repairQty) return no(`${quantity > 1 ? `${repairQty} ${are(repairQty)}` : 'This item is'} under repair. Mark ${quantity > 1 ? 'them' : 'it'} repaired before ${doing} it.`);
      if (retired && action === 'move') return no('This item has been retired.');
      return { updates: {} };
    }
    default:
      return no('That change is not supported.');
  }
}

/** Does an activityLog row belong to this record? Rows written since COH-018 carry
 *  the document id; older ones only the display id, which may have belonged to an
 *  earlier, deleted record: those from before this record was created are not its own.
 *  The allowance covers a device clock that disagrees with the server's. */
const CLOCK_ALLOWANCE_MS = 10 * 60 * 1000;
export function isRowForRecord(row, docId, displayId, createdAt) {
  if (row.recordDocId) return row.recordDocId === docId;
  if (row.itemId !== displayId) return false;
  const created = Date.parse(createdAt), at = Date.parse(row.timestamp);
  return !(at < created - CLOCK_ALLOWANCE_MS); // an unknown date on either side keeps the row
}

/** Combine row lists into one newest-first history without duplicates. */
export function mergeHistory(...lists) {
  const byId = new Map();
  for (const row of lists.flat()) byId.set(row._docId, row);
  // A row just written has no server time yet: it is the newest.
  const key = (r) => r.timestamp || '\uffff';
  return [...byId.values()].sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0));
}
