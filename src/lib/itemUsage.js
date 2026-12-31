// How often items go out and for how long, from activity rows. Shared by the Insights
// screen and its printed report. PURE.
import { LEGACY_LOAN } from './itemStock.js';

const byTime = (a, b) => (a.timestamp || '').localeCompare(b.timestamp || '');

/** { itemId: number of checkouts } */
export function checkoutCounts(log) {
  const counts = {};
  for (const l of log) if (l.action === 'check_out') counts[l.itemId] = (counts[l.itemId] || 0) + 1;
  return counts;
}

/** { itemId: average days out }. A return is paired with its own checkout by loan id. Rows
 *  from before loans had ids pair with the item's latest earlier checkout. A loan whose
 *  checkout is older than the rows given is left out rather than paired with someone else's. */
export function averageDaysOut(log) {
  const checkouts = log.filter(l => l.action === 'check_out').sort(byTime);
  const byLoan = new Map(checkouts.filter(c => c.details?.loanId).map(c => [c.details.loanId, c]));
  const older = checkouts.filter(c => !c.details?.loanId).reverse();
  const days = {};
  for (const ret of log.filter(l => l.action === 'return')) {
    const loanId = ret.details?.loanId;
    const out = loanId && loanId !== LEGACY_LOAN
      ? byLoan.get(loanId)
      : older.find(c => c.itemId === ret.itemId && c.timestamp < ret.timestamp);
    // A row just written has no server time yet.
    if (out?.timestamp && ret.timestamp) (days[ret.itemId] ||= []).push((new Date(ret.timestamp) - new Date(out.timestamp)) / 86400000);
  }
  return Object.fromEntries(Object.entries(days)
    .map(([id, all]) => [id, Math.round((all.reduce((s, v) => s + v, 0) / all.length) * 10) / 10]));
}
