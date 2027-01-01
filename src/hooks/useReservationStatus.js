import { useCallback } from 'react';
import { collection, doc, getDocsFromServer, query, runTransaction, where } from 'firebase/firestore';
import { db } from '../firebase.js';
import { bookingProblem, reservedQty } from '../lib/equipmentBooking.js';
import { localDateStr } from '../utils/date.js';

// Approve, deny, cancel or complete a reservation (COH-020). Refused when someone else has
// changed its status since the screen showed it. Returns whether it was saved; a refusal
// or failure has already been shown.
export function useReservationStatus({ churchId, handleErr, setError }) {
  return useCallback(async (res, updates) => {
    try {
      const at = (name) => collection(db, 'churches', churchId, name);
      const approvesItem = updates.status === 'Approved' && res.itemDocId;
      // A transaction cannot query, so two approvals in the same second can both pass.
      // Checkout is the hard stop: it counts units inside its transaction.
      const others = approvesItem
        ? (await getDocsFromServer(query(at('reservations'), where('itemDocId', '==', res.itemDocId)))).docs.map(d => ({ _docId: d.id, ...d.data() }))
        : [];
      const problem = await runTransaction(db, async (tx) => {
        const ref = doc(at('reservations'), res._docId);
        const snap = await tx.get(ref);
        if (!snap.exists()) return 'That reservation no longer exists.';
        const current = snap.data();
        if (current.status !== res.status) return `Someone changed this reservation to ${current.status}, so nothing was saved.`;
        if (approvesItem) {
          const item = await tx.get(doc(at('items'), res.itemDocId));
          if (!item.exists() || item.data().status === 'Disposed') return 'This item has been retired or removed, so the reservation cannot be approved.';
          // Other pending requests do not block: choosing between them is what approving is.
          const short = bookingProblem({
            item: { _docId: item.id, ...item.data() }, qty: reservedQty(current), from: current.eventDate, to: current.returnDate,
            reservations: others, today: localDateStr(new Date()), excludeId: res._docId, statuses: ['Approved'],
          });
          if (short) return `Not approved. ${short}`;
        }
        tx.update(ref, updates);
        return null;
      });
      if (problem) { setError(problem); return false; }
      return true;
    } catch (err) { handleErr(err, { op: 'changeReservationStatus' }); return false; }
  }, [churchId, handleErr, setError]);
}
