// COH-020 Batch B — what a supply's count means, and how it may change.
// `quantity: null` = not counted. `minQuantity: null` = no low-stock alert.
// PURE + dependency-free. The store runs changeStock inside a transaction.
// SERVER TWIN: isCounted / isLowStock are copied in functions/lib/attention.js,
// pinned by functions/test/supply-stock.test.mjs.

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

export const isCounted = (supply) => isNumber(supply.quantity);

/** Only a counted supply with an alert level can be low. */
export const isLowStock = (supply) =>
  isCounted(supply) && isNumber(supply.minQuantity) && supply.quantity <= supply.minQuantity;

/** 'uncounted' | 'out' | 'low' | 'ok'. A real count of 0 is out, alert level or not. */
export function stockLevel(supply) {
  if (!isCounted(supply)) return 'uncounted';
  if (supply.quantity <= 0) return 'out';
  return isLowStock(supply) ? 'low' : 'ok';
}

/** "12 box", or "Not counted". */
export function stockText(supply) {
  return isCounted(supply) ? `${supply.quantity}${supply.unit ? ' ' + supply.unit : ''}` : 'Not counted';
}

/** A count or alert-level box: blank → null, a number of 0 or more → that number,
 *  anything else → undefined (refuse it). */
export function parseCount(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Decide a stock change from the CURRENT record. Returns { updates } or { error }. */
export function changeStock(supply, action, data = {}) {
  if (!supply) return { error: 'That supply no longer exists.' };
  if (action === 'set_count') {
    // First count only: correcting an existing one is admin-only (DEC-2026-026).
    if (isCounted(supply)) return { error: `Someone already set the count to ${supply.quantity}, so nothing was changed.` };
    const quantity = parseCount(data.quantity);
    if (quantity == null) return { error: 'Enter a count of 0 or more.' };
    const minQuantity = parseCount(data.minQuantity);
    if (minQuantity === undefined) return { error: 'The alert level cannot be negative.' };
    return { updates: { quantity, minQuantity } };
  }
  // An admin's correction (null = not counted). `from` = the count the form opened with.
  if (action === 'correct_count') {
    const now = supply.quantity ?? null;
    if (now !== (data.from ?? null)) return { error: `The count changed to ${now ?? 'not counted'} while this was open, so nothing was saved. Close this and open Edit again.` };
    const quantity = parseCount(data.quantity);
    if (quantity === undefined) return { error: 'Enter a count of 0 or more, or leave it blank.' };
    return { updates: { quantity } };
  }
  const qty = Number(data.qty);
  if (!(qty > 0) || !Number.isFinite(qty)) return { error: 'Enter a quantity above 0.' };
  if (!isCounted(supply)) return { error: 'This supply is not counted yet. Set a count first.' };
  if (action === 'use') {
    if (qty > supply.quantity) return { error: `Only ${supply.quantity} left, so nothing was logged.` };
    return { updates: { quantity: supply.quantity - qty } };
  }
  if (action === 'restock') return { updates: { quantity: supply.quantity + qty, lastRestocked: data.now } };
  return { error: 'That change is not supported.' };
}
