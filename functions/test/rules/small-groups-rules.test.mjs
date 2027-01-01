// COH-021: the Small Groups Hub holds home locations. Invented people only.
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, deleteDoc, collection } from 'firebase/firestore';

const FXCC = '6cksNI9Uv8h0jXptdTESnXTXFgF3-church', OTHER = 'other-church';
const P = (sub, c = FXCC) => `churches/${c}/${sub}`;
let env;
const seed = (path, data) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), path), data); });
const as = (uid, token = {}) => env.authenticatedContext(uid, { email: `${uid}@x.test`, email_verified: true, ...token }).firestore();
const read = (db, path) => getDoc(doc(db, path));

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-shepherd-rules',
    firestore: { rules: readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  const users = [['listed', FXCC, 'manager', true], ['admin', FXCC, 'admin', true], ['elder', FXCC, 'user', true], ['gone', FXCC, 'manager', false], ['moved', OTHER, 'admin', true]];
  for (const [uid, churchId, role, active] of users) await seed(`users/${uid}`, { churchId, role, active, name: uid });
  await seed(P('config/smallGroupsAccess'), { emails: ['listed@x.test', 'gone@x.test', 'moved@x.test'] });
  await seed(P('config/smallGroupsAccess', OTHER), { emails: ['moved@x.test'] });
  await seed(P('config/shepherdAccess'), { emails: ['elder@x.test'] });
  for (const d of ['smallGroups/current', 'smallGroups/attendance', 'smallGroups/changes', 'smallGroups/status', 'smallGroups/extra', 'smallGroupsGeocode/a', 'config/smallGroupsSync', 'shepherdPeople/p1']) await seed(P(d), { x: 1 });
  await seed(P('smallGroups/current', OTHER), { x: 1 });
});

test('someone on the list reads the snapshot and status, in any letter case', async () => {
  await assertSucceeds(read(as('listed'), P('smallGroups/current')));
  for (const d of ['status', 'attendance', 'changes']) await assertSucceeds(read(as('listed'), P(`smallGroups/${d}`)));
  await assertSucceeds(read(as('listed'), P('smallGroups/access')));
  await assertSucceeds(read(as('listed', { email: 'Listed@X.test' }), P('smallGroups/current')));
});

test('no one else reads it: admin, elder, deactivated, other church, unverified, signed out', async () => {
  const others = [as('admin'), as('elder', { elder: true }), as('gone'), as('moved'), as('listed', { email_verified: false }), env.unauthenticatedContext().firestore()];
  for (const db of others) for (const d of ['current', 'attendance', 'changes', 'status', 'access']) await assertFails(read(db, P(`smallGroups/${d}`)));
});

test('an access list in another church opens nothing', async () => {
  await assertFails(read(as('moved'), P('smallGroups/current', OTHER)));
});

test('removal from the list, a malformed list and a missing list all deny', async () => {
  await seed(P('config/smallGroupsAccess'), { emails: [] });
  await assertFails(read(as('listed'), P('smallGroups/current')));
  await seed(P('config/smallGroupsAccess'), { emails: { 'listed@x.test': true } });
  await assertFails(read(as('listed'), P('smallGroups/current')));
  await env.withSecurityRulesDisabled(c => deleteDoc(doc(c.firestore(), P('config/smallGroupsAccess'))));
  await assertFails(read(as('listed'), P('smallGroups/current')));
});

test('server-only documents, listing and every write are denied, even to someone on the list', async () => {
  const db = as('listed');
  for (const d of ['smallGroups/extra', 'smallGroupsGeocode/a', 'config/smallGroupsAccess', 'config/smallGroupsSync']) await assertFails(read(db, P(d)));
  for (const c of ['smallGroups', 'smallGroupsGeocode']) await assertFails(getDocs(collection(db, P(c))));
  for (const who of [db, as('admin')]) {
    for (const d of ['smallGroups/current', 'smallGroups/attendance', 'smallGroups/changes', 'smallGroups/status', 'smallGroupsGeocode/a', 'config/smallGroupsAccess', 'config/smallGroupsSync']) {
      await assertFails(setDoc(doc(who, P(d)), { emails: ['admin@x.test'] }));
    }
  }
});

test('this access does not open the Shepherd Hub', async () => {
  await assertFails(read(as('listed'), P('shepherdPeople/p1')));
  await assertFails(read(as('listed', { elder: true }), P('shepherdPeople/p1')));
});
