// May this person use the Small Groups Hub? The Firestore rules decide; this
// asks them by reading smallGroups/access, which never exists. Nothing may
// listen to that document: Firestore would then answer from the open listener
// without checking the rules again. It asks again when the tab
// regains focus and every 15 minutes, so someone removed from the list loses
// the page even if it is already open.
import { useEffect, useState } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../firebase.js';

const EVERY = 15 * 60 * 1000;

export function useSmallGroupsAccess(churchId, uid, eligible) {
  const [allowedFor, setAllowedFor] = useState(null);
  const who = eligible && churchId && uid ? `${churchId}/${uid}` : null;
  useEffect(() => {
    if (!who) return undefined;
    let live = true;
    const ask = async () => {
      try {
        await getDocFromServer(doc(db, `churches/${churchId}/smallGroups/access`));
        if (live) setAllowedFor(who);
      } catch (e) {
        // Only a refusal takes access away; being offline does not.
        if (live && e?.code === 'permission-denied') setAllowedFor(null);
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') ask(); };
    ask();
    const timer = setInterval(ask, EVERY);
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [who, churchId]);
  return !!who && allowedFor === who;
}
