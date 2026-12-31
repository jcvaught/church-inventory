import { useCallback } from 'react';
import { collection, doc, getDocsFromServer, query, runTransaction, where } from 'firebase/firestore';
import { db } from '../firebase.js';
import { findEntry, inUseReason, renameOnRecord, renameTarget, withTarget } from '../lib/settingsLists.js';

const CHUNK = 100;
const MAX_PASSES = 5;
// Lists whose entries are written on items and supplies, and how to find those records.
const USED_BY = {
  locations: (entry) => where('location', '==', entry),
  tags: (entry) => where('tags', 'array-contains', entry),
};
// A Space's own location is typed text, but equipment suggestions match on it, so it
// follows a rename. It does not block removing the entry.
const CARRIERS = { locations: ['items', 'supplies', 'rooms'], tags: ['items', 'supplies'] };
const LIST_NAMES = { locations: 'Locations', tags: 'Tags', ministries: 'Ministries' };

// Edits to the Settings lists, and the records that carry their entries (COH-020).
// Every write reads the current list first: two people editing at once, or a stale
// screen, used to put back what the other had removed. Each function returns whether
// it was saved; a refusal or failure has already been shown.
export function useSettingsLists({ churchId, userId, logActivity, handleErr, setError }) {
  const settingsRef = () => doc(db, 'churches', churchId, 'config', 'settings');
  const recordsRef = (name) => collection(db, 'churches', churchId, name);

  const editList = (key, change) => runTransaction(db, async (tx) => {
    const snap = await tx.get(settingsRef());
    const list = (snap.exists() && snap.data()[key]) || [];
    const next = change(list);
    if (next !== list) tx.set(settingsRef(), { [key]: next }, { merge: true });
    return next;
  });

  // Apply `change(record)` to every record in `names` matching `filter`. Each record is
  // read again inside the transaction that writes it, so an edit or delete made in the
  // meantime is respected. Safe to run again after an interruption.
  async function sweep(names, filter, change) {
    let count = 0;
    for (const name of names) {
      for (let pass = 0; ; pass++) {
        const found = await getDocsFromServer(query(recordsRef(name), filter));
        const due = found.docs.filter(d => change(d.data())).map(d => d.ref);
        if (!due.length) break;
        if (pass === MAX_PASSES) throw new Error('Records kept changing during the rename. Please run it again.');
        for (let i = 0; i < due.length; i += CHUNK) {
          count += await runTransaction(db, async (tx) => {
            const snaps = await Promise.all(due.slice(i, i + CHUNK).map(ref => tx.get(ref)));
            let changed = 0;
            for (const snap of snaps) {
              const updates = snap.exists() && change(snap.data());
              if (!updates) continue;
              tx.update(snap.ref, name !== 'supplies' ? { ...updates, updatedAt: new Date().toISOString() } : updates);
              changed++;
            }
            return changed;
          });
        }
      }
    }
    return count;
  }

  const addListEntry = useCallback(async (key, value) => {
    try {
      const entry = value.trim();
      await editList(key, list => (findEntry(list, entry) ? list : [...list, entry]));
      return true;
    } catch (err) { handleErr(err, { op: 'addListEntry' }); return false; }
  }, [churchId]);

  const removeListEntry = useCallback(async (key, entry) => {
    try {
      if (USED_BY[key]) {
        const [items, supplies] = await Promise.all(['items', 'supplies'].map(async (name) =>
          (await getDocsFromServer(query(recordsRef(name), USED_BY[key](entry)))).docs.map(d => d.data())));
        const reason = inUseReason(entry, items, supplies);
        if (reason) { setError(reason); return false; }
      }
      await editList(key, list => list.filter(e => e !== entry));
      return true;
    } catch (err) { handleErr(err, { op: 'removeListEntry' }); return false; }
  }, [churchId]);

  // Add the new name, move the records, then drop the old name. Stopped at any point,
  // both names are in the list and running the same rename again finishes it.
  // Returns { to, count }, or false.
  const renameListEntry = useCallback(async (key, from, typed) => {
    try {
      let to = null;
      await editList(key, (list) => {
        to = list.includes(from) ? renameTarget(list, from, typed) : null;
        if (to === null || to === from) return list;
        // Nothing to move for this list, so it is renamed in one step.
        return USED_BY[key] ? withTarget(list, from, to) : withTarget(list, from, to).filter(e => e !== from);
      });
      if (to === null) { setError(`"${from}" is no longer in the list. Someone may have just changed it.`); return false; }
      if (to === from) return { to, count: 0 };
      const change = (record) => renameOnRecord(key, record, from, to);
      let count = 0;
      if (USED_BY[key]) {
        // Twice, because someone can save the old name while the first pass runs. Both
        // come before the old name is dropped: after that, a failure could not be re-run.
        for (let i = 0; i < 2; i++) count += await sweep(CARRIERS[key], USED_BY[key](from), change);
        await editList(key, list => list.filter(e => e !== from));
      }
      await logActivity('rename_entry', to, userId, { list: LIST_NAMES[key], from, to, recordsUpdated: count });
      return { to, count };
    } catch (err) {
      handleErr(err, { op: 'renameListEntry' });
      setError(`The rename of "${from}" did not finish. Nothing is lost: check your connection, then rename it again to complete it.`);
      return false;
    }
  }, [churchId, userId, logActivity]);

  // Items and supplies carry a copy of their Space's name. Runs on every save of a
  // Space, so saving again also repairs a copy that an earlier save left behind.
  const copySpaceName = useCallback(async (roomDocId, name) => {
    try {
      await sweep(['items', 'supplies'], where('roomDocId', '==', roomDocId), r => (r.roomName === name ? null : { roomName: name }));
      return true;
    } catch (err) {
      handleErr(err, { op: 'copySpaceName' });
      setError('The space was saved, but some of its items still show the old name. Save it again to finish.');
      return false;
    }
  }, [churchId]);

  return { addListEntry, removeListEntry, renameListEntry, copySpaceName };
}
