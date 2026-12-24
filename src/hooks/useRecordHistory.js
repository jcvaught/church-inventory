import { useEffect, useState } from 'react';
import { isRowForRecord, mergeHistory } from '../lib/itemTransitions.js';

// One item's or supply's full history. The live activityLog holds only the
// newest 100 church-wide rows, so older rows are fetched when a record is opened.
export function useRecordHistory(store, record, displayId) {
  const docId = record?._docId;
  const createdAt = record?.createdAt;
  const { activityLog, loadRecordHistory } = store;
  const [loaded, setLoaded] = useState({ docId: null, rows: [], failed: false });
  useEffect(() => {
    if (!docId) return undefined;
    let cancelled = false;
    loadRecordHistory(docId, displayId, createdAt).then(rows => {
      if (!cancelled) setLoaded({ docId, rows: rows || [], failed: !rows });
    });
    return () => { cancelled = true; };
  }, [docId, displayId, createdAt, loadRecordHistory]);
  const ready = loaded.docId === docId;
  const live = docId ? (activityLog || []).filter(l => isRowForRecord(l, docId, displayId, createdAt)) : [];
  return { rows: docId ? mergeHistory(ready ? loaded.rows : [], live) : [], loading: !!docId && !ready, failed: ready && loaded.failed };
}
