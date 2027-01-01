// Listens to one Small Groups Hub document. If access is removed or the read
// fails for good, the data is dropped so nothing stays on screen.
import { useEffect, useState } from 'react';
import { doc } from 'firebase/firestore';
import { db } from '../firebase.js';
import { onSnapshotResilient } from '../utils/resilientSnapshot.js';

export function useSmallGroupsDoc(churchId, name) {
  const [state, setState] = useState({ loading: true, data: null, failed: false });
  useEffect(() => onSnapshotResilient(`smallGroups:${name}`, doc(db, `churches/${churchId}/smallGroups/${name}`),
    s => setState({ loading: false, data: s.exists() ? s.data() : null, failed: false }),
    (e, { willRetry } = {}) => { if (!willRetry) setState({ loading: false, data: null, failed: true }); }), [churchId, name]);
  return state;
}
