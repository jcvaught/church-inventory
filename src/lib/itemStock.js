// COH-020 Batch C — how many units of an item exist, who has them, and how many are free.
// Every screen asks itemStock(); none does its own sums or reads `status` to decide what is allowed.
// PURE + dependency-free.
//
// `loans` (map of loan id → { person, qty, date, returnDate, purpose, ministry, reservationId, by })
// is the truth once it exists. Without it the older fields are read: Checked Out = one loan of the
// whole quantity, Under Repair = every unit in repair. status / assignedTo / expectedReturn stay
// filled in as a summary (summaryOf) for exports, emails and anything that only shows them.
// SERVER TWIN: itemLoans is copied in functions/lib/attention.js, pinned by attention.test.mjs.

export const LEGACY_LOAN = 'legacy';

/** A whole number of 1 or more, from a number or a form box; anything else → null. */
export function wholeUnits(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

/** The item's loans, oldest first, each with its `id`. A retired item has none. */
export function itemLoans(item) {
  if (item.status === 'Disposed') return [];
  if (item.loans) {
    return Object.entries(item.loans).map(([id, loan]) => ({ ...loan, id }))
      .sort((a, b) => ((a.date || '') + a.id < (b.date || '') + b.id ? -1 : 1));
  }
  if (item.status !== 'Checked Out' && item.status !== 'In Use') return [];
  return [{
    id: LEGACY_LOAN, person: item.assignedTo || '', qty: wholeUnits(item.quantity) || 1, date: item.checkOutDate || '',
    returnDate: item.expectedReturn || '', purpose: item.checkOutPurpose || '', ministry: '', reservationId: null, by: '',
  }];
}

/** { quantity, loans, loaned, repairQty, free } */
export function itemStock(item) {
  const quantity = wholeUnits(item.quantity) || 1;
  const loans = itemLoans(item);
  const loaned = loans.reduce((sum, l) => sum + l.qty, 0);
  const retired = item.status === 'Disposed';
  const repairQty = retired ? 0 : item.loans ? item.repairQty || 0 : item.status === 'Under Repair' ? quantity : 0;
  return { quantity, loans, loaned, repairQty, free: retired ? 0 : Math.max(0, quantity - loaned - repairQty) };
}

/** The stock fields to write, with the summary the older fields carry. `loans` = itemLoans() shape. */
export function summaryOf(quantity, loans, repairQty) {
  const [first] = [...loans].sort((a, b) => (a.date || '').localeCompare(b.date || '')); // a checkout can be back-dated
  const free = quantity - loans.reduce((sum, l) => sum + l.qty, 0) - repairQty;
  return {
    loans: Object.fromEntries(loans.map(({ id, ...loan }) => [id, loan])),
    repairQty,
    status: loans.length ? 'Checked Out' : free < 1 ? 'Under Repair' : 'Available',
    assignedTo: loans.map(l => (quantity > 1 ? `${l.person} (${l.qty})` : l.person)).join(', '),
    checkOutDate: first?.date || '',
    expectedReturn: loans.map(l => l.returnDate).filter(Boolean).sort()[0] || '',
    checkOutPurpose: first?.purpose || '',
  };
}

/** Status filters overlap on purpose: with some units out, an item is Available AND Checked Out. */
export function hasStatus(item, status) {
  if (item.status === 'Disposed' || status === 'Disposed') return item.status === status;
  const inUse = !item.loans && item.status === 'In Use'; // an older status nothing sets any more
  const { free, loans, repairQty } = itemStock(item);
  if (status === 'In Use') return inUse;
  if (status === 'Checked Out') return loans.length > 0 && !inUse;
  if (status === 'Under Repair') return repairQty > 0;
  return status === 'Available' && free > 0;
}

/** What a status pill shows: { status (its colour), label }. A single item reads as it always has. */
export function stockBadge(item) {
  const { quantity, free, loans, repairQty } = itemStock(item);
  // Not read from `status` once loans exist: a tab from before Batch C could have changed it.
  const status = item.loans && item.status !== 'Disposed'
    ? (loans.length ? 'Checked Out' : repairQty ? 'Under Repair' : 'Available')
    : item.status || 'Available';
  if (status === 'Disposed' || quantity === 1) return { status, label: status };
  return free > 0
    ? { status: 'Available', label: free === quantity ? `${free} available` : `${free} of ${quantity} available` }
    : { status, label: `0 of ${quantity} available` };
}

/** "24 free, 15 checked out, 5 in repair" */
export function stockBreakdown(item) {
  const { free, loaned, repairQty } = itemStock(item);
  return [`${free} free`, loaned && `${loaned} checked out`, repairQty && `${repairQty} in repair`].filter(Boolean).join(', ');
}

/** The loans past their due date. */
export const overdueLoans = (item, today) => itemLoans(item).filter(l => l.returnDate && l.returnDate < today);
