// COH-018 — what may happen to an inventory item, decided from its CURRENT record.
// The store runs this inside a transaction, so two people acting on the same item
// cannot overwrite each other: the second one gets the reason instead.
// PURE + dependency-free. Returns { updates } or { error }.

const CLEAR_CHECKOUT = { assignedTo: '', checkOutDate: '', expectedReturn: '', checkOutPurpose: '' };
const CLEAR_REPAIR = { repairIssue: '', repairHandler: '', repairExpectedDate: '' };
const RETIRED_FIELDS = ['disposedReason', 'disposedDate', 'disposedBy', 'disposedNotes', 'recoveryValue'];
const isOut = (status) => status === 'Checked Out' || status === 'In Use';

function describe(item) {
  if (isOut(item.status)) return item.assignedTo ? `${item.assignedTo} already has this item.` : 'This item is already checked out.';
  if (item.status === 'Under Repair') return 'This item is under repair.';
  if (item.status === 'Disposed') return 'This item has been retired.';
  return 'This item is not checked out.';
}

export function transitionItem(item, action, data = {}) {
  if (!item) return { error: 'That item no longer exists.' };
  const status = item.status || 'Available'; // oldest records have no status
  const no = (error) => ({ error });
  switch (action) {
    case 'check_out':
      if (status !== 'Available') return no(describe(item));
      return { updates: { status: 'Checked Out', assignedTo: data.person, checkOutDate: data.date || '', expectedReturn: data.returnDate || '', checkOutPurpose: data.purpose || '' } };
    case 'return': {
      if (!isOut(status)) return no(status === 'Available' ? 'This item has already been returned.' : describe(item));
      // Owner decision 2026-12-24: a damaged return goes to repair, not back on the shelf.
      const damaged = data.condition === 'Damaged';
      return { updates: {
        status: damaged ? 'Under Repair' : 'Available',
        ...(damaged && { repairIssue: 'Returned damaged', repairHandler: '', repairExpectedDate: '' }),
        ...CLEAR_CHECKOUT, condition: data.condition,
      } };
    }
    case 'repair':
      if (status !== 'Available') return no(describe(item));
      return { updates: { status: 'Under Repair', repairIssue: data.issue, repairHandler: data.handler || '', repairExpectedDate: data.expectedDate || '' } };
    case 'repaired':
      if (status !== 'Under Repair') return no('This item is no longer under repair.');
      return { updates: {
        status: 'Available', ...CLEAR_REPAIR,
        // A repaired item is no longer "Damaged"; any other condition is left alone.
        ...(item.condition === 'Damaged' && { condition: 'Good' }),
      } };
    case 'retire':
      if (status === 'Disposed') return no('This item has already been retired.');
      return { updates: {
        status: 'Disposed', ...CLEAR_CHECKOUT, ...CLEAR_REPAIR,
        disposedReason: data.reason, disposedDate: data.date, disposedBy: data.userId,
        disposedNotes: data.notes || '', recoveryValue: data.recoveryValue || null,
      } };
    case 'unretire': {
      if (status !== 'Disposed') return no('This item is no longer retired.');
      const prior = data.prior || {};
      return { updates: {
        status: prior.status || 'Available',
        ...Object.fromEntries(Object.keys({ ...CLEAR_CHECKOUT, ...CLEAR_REPAIR }).map(k => [k, prior[k] ?? ''])),
        ...Object.fromEntries(RETIRED_FIELDS.map(k => [k, null])),
      } };
    }
    case 'move':
      if (isOut(status)) return no(`${describe(item)} Return it before moving it.`);
      // Moving deletes the item, so its repair or retirement record would be lost.
      if (status !== 'Available') return no(describe(item));
      return { updates: {} };
    default:
      return no('That change is not supported.');
  }
}

/** A minimum-stock entry: 0 is a real choice; only blank/invalid falls back to 5. */
export function parseMinQuantity(value) {
  if (value == null || String(value).trim() === '') return 5;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 5;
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
