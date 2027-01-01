// COH-021: final state in Firestore after a sync. Invented people only.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FieldValue } from 'firebase-admin/firestore';
import { loadFunctions, mockCallable, db, purgeChurch, installFetchStub } from './setup.mjs';

const { syncSmallGroups, cachedGeocode, assignColors } = createRequire(import.meta.url)('../../lib/smallGroupsSync.js');

const C = 'sg-sync-church', FXCC = '6cksNI9Uv8h0jXptdTESnXTXFgF3-church', P = s => `churches/${C}/${s}`;
let funcs;
before(async () => { funcs = await loadFunctions(); });

const addr = n => ({ street_line_1: `${n} Oak St`, city: 'Testville', state: 'VA', zip: '00001' });
const data = (n = 4) => ({
  groups: [{ id: '7', name: 'A' }], listRefreshed: null,
  people: Array.from({ length: n }, (_, i) => ({ id: String(i), name: `P${i}`, groups: i < n / 2 ? ['7'] : [], attendee: true, address: addr(i + 1) })),
});
const found = async rows => new Map(rows.map(a => [a.key, { lat: 38, lng: -77 }]));
const run = (over = {}) => syncSmallGroups(db(), FieldValue, { churchId: C, appId: 'a', secret: 'b', source: 'test', load: async () => data(), lookup: found, ...over });
const get = async s => (await db().doc(P(s)).get()).data();

beforeEach(async () => {
  await purgeChurch(C);
  await db().doc(P('config/smallGroupsSync')).set({ groupType: 'T', listId: '1', excludeGroupIds: [] });
});

test('publishes one snapshot, frees the lock, and stores no street address', async () => {
  const r = await run();
  assert.deepEqual([r.people, r.mapped, r.enrollments], [4, 4, 2]);
  const cur = await get('smallGroups/current');
  assert.equal(cur.people[0].lat, 38);
  assert.equal(cur.groups[0].color, 0);
  assert.equal((await get('config/smallGroupsSync')).runId, null);
  const cache = (await db().collection(P('smallGroupsGeocode')).get()).docs;
  assert.equal(cache.length, 4);
  assert.ok(!/oak/i.test(JSON.stringify([cur, r, cache.map(d => [d.id, d.data()])])));
});

test('a failed read, an empty read and a big drop all keep the last good snapshot', async () => {
  await run({ load: async () => data(10) });
  const bad = [async () => { throw new Error('small-groups: Planning Center returned 500'); }, async () => data(0), async () => data(4)];
  for (const load of bad) {
    await assert.rejects(run({ load }));
    assert.equal((await get('smallGroups/current')).people.length, 10);
    assert.equal((await get('smallGroups/status')).ok, false);
    assert.equal((await get('config/smallGroupsSync')).runId, null);
  }
});

test('an empty first read publishes nothing', async () => {
  await assert.rejects(run({ load: async () => data(0) }), /no enrollments/);
  assert.equal(await get('smallGroups/current'), undefined);
});

test('a geocoder outage still publishes, keeps known places, and is retried', async () => {
  await run();
  const r = await run({ load: async () => data(5), lookup: async () => { throw new Error('down'); } });
  assert.equal(r.outage, true);
  const people = (await get('smallGroups/current')).people;
  assert.equal(people[0].lat, 38);
  assert.equal(people[4].reason, 'Lookup unavailable');
  await run({ load: async () => data(5) });
  assert.equal((await get('smallGroups/current')).people[4].lat, 38);
});

test('known addresses are not sent again; a miss is asked again after 30 days', async () => {
  const sent = [], day = 86400000;
  const miss = async rows => { sent.push(rows.length); return new Map(rows.map(a => [a.key, { reason: 'Address not found' }])); };
  for (const t of [day, 29 * day, 32 * day]) await cachedGeocode(db(), C, [{ key: 'k1' }], t, miss);
  assert.deepEqual(sent, [1, 1]);
});

test('a second run is refused while one is going; a run that lost its lock cannot publish', async () => {
  const load = async () => {
    await assert.rejects(run(), /another sync/);
    await db().doc(P('config/smallGroupsSync')).update({ runId: 'newer' });
    return data();
  };
  await assert.rejects(run({ load }), /another sync/);
  assert.equal(await get('smallGroups/current'), undefined);
  assert.equal((await get('config/smallGroupsSync')).runId, 'newer');
});

test('a group keeps its color when others come and go', () => {
  const one = assignColors(null, [{ id: '5' }, { id: '9' }]);
  const two = assignColors(one, [{ id: '9' }, { id: '3' }]);
  assert.deepEqual(two.map(g => [g.id, g.color]), [['9', 1], ['3', 0]]);
});

test('refresh is refused to anyone off the list, before Planning Center is contacted', async () => {
  await db().doc(`churches/${FXCC}/config/smallGroupsAccess`).set({ emails: ['sg-listed@x.test', 'sg-off@x.test'] });
  await db().doc(`churches/${FXCC}/config/smallGroupsSync`).delete();
  const user = (uid, extra) => db().doc(`users/${uid}`).set({ churchId: FXCC, role: 'admin', active: true, ...extra });
  await user('sg-admin');
  await user('sg-off', { active: false });
  await user('sg-listed');
  const call = (uid, verified = true) => funcs.refreshSmallGroups.run(mockCallable(uid, {}, { token: { email: `${uid}@x.test`, email_verified: verified, elder: true } }));
  const net = installFetchStub();
  try {
    await assert.rejects(call('sg-admin'), e => e.code === 'permission-denied');
    await assert.rejects(call('sg-off'), e => e.code === 'permission-denied');
    await assert.rejects(call('sg-listed', false), e => e.code === 'permission-denied');
    await assert.rejects(funcs.refreshSmallGroups.run(mockCallable(null)), e => e.code === 'unauthenticated');
    // On the list: past the gate, then stops because nothing is configured.
    await assert.rejects(call('sg-listed'), e => e.code === 'internal');
    assert.equal(net.calls.length, 0);
  } finally { net.restore(); }
});
