// Small Groups Hub: who may use it, and the nightly/on-demand sync that
// publishes one map snapshot. Plan: docs/SMALL-GROUPS-HUB-PLAN-2026-12-31.md.
//
// churches/{id}/smallGroups/current      the snapshot the page reads
// churches/{id}/smallGroups/attendance   a year of meetings and who was marked present
// churches/{id}/smallGroups/changes      who left, leader and list changes, by sync
// churches/{id}/smallGroups/status       last attempt, for the page
// churches/{id}/smallGroupsGeocode/{h}   address lookups, server only
// churches/{id}/config/smallGroupsAccess {emails: []}, server only
// churches/{id}/config/smallGroupsSync   settings and lock, server only
const { createHash, randomUUID } = require('node:crypto');
const { makeClient, loadSmallGroups, placePeople, geocode, loadAttendance, trimAttendance, diffSnapshots } = require('./smallGroups');

const LOCK_MS = 10 * 60 * 1000;
const RETRY_MISS_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 800 * 1024;
const KEEP_CHANGES_MS = 730 * 24 * 60 * 60 * 1000;

const paths = (churchId) => ({
  current: `churches/${churchId}/smallGroups/current`,
  attendance: `churches/${churchId}/smallGroups/attendance`,
  changes: `churches/${churchId}/smallGroups/changes`,
  status: `churches/${churchId}/smallGroups/status`,
  cache: `churches/${churchId}/smallGroupsGeocode`,
  access: `churches/${churchId}/config/smallGroupsAccess`,
  sync: `churches/${churchId}/config/smallGroupsSync`,
});

// The same test as isSmallGroupsUser() in firestore.rules, read fresh each call.
async function canUseSmallGroups(db, churchId, auth) {
  const t = auth?.token || {};
  if (!auth?.uid || t.email_verified !== true || typeof t.email !== 'string') return false;
  const [profile, access] = await Promise.all([db.doc(`users/${auth.uid}`).get(), db.doc(paths(churchId).access).get()]);
  if (!profile.exists || profile.get('churchId') !== churchId || profile.get('active') === false) return false;
  const emails = access.exists ? access.get('emails') : null;
  return Array.isArray(emails) && emails.includes(t.email.toLowerCase());
}

const hash = key => createHash('sha256').update(key).digest('hex');

// Looks up only addresses not already known. "Not found" is retried after 30
// days; an outage is never stored, so it is retried on the next run.
async function cachedGeocode(db, churchId, addresses, now = Date.now(), lookup = geocode) {
  const rows = [...new Map(addresses.map(a => [a.key, a])).values()];
  const col = db.collection(paths(churchId).cache);
  const result = new Map(), ask = [];
  for (let i = 0; i < rows.length; i += 300) {
    const part = rows.slice(i, i + 300);
    const snaps = await db.getAll(...part.map(a => col.doc(hash(a.key))));
    snaps.forEach((s, j) => {
      const d = s.data();
      if (d && typeof d.lat === 'number') result.set(part[j].key, { lat: d.lat, lng: d.lng });
      else if (d?.reason && now - d.at < RETRY_MISS_MS) result.set(part[j].key, { reason: d.reason });
      else ask.push(part[j]);
    });
  }
  if (!ask.length) return { result, outage: false };
  let found, outage = false;
  try { found = await lookup(ask); } catch { found = new Map(); outage = true; }
  const writer = db.bulkWriter();
  for (const a of ask) {
    const spot = found.get(a.key) || { reason: 'Lookup unavailable' };
    result.set(a.key, spot);
    if (spot.reason === 'Lookup unavailable') outage = true;
    else writer.set(col.doc(hash(a.key)), { ...spot, at: now });
  }
  await writer.close();
  return { result, outage };
}

// A group keeps its color number for life; a new group takes the lowest free one.
function assignColors(previous, groups) {
  const before = new Map((previous || []).map(g => [g.id, g.color]));
  const used = new Set(groups.map(g => before.get(g.id)).filter(Number.isInteger));
  const out = new Map();
  for (const g of [...groups].sort((a, b) => Number(a.id) - Number(b.id))) {
    let c = before.get(g.id);
    if (!Number.isInteger(c)) {
      c = 0;
      while (used.has(c)) c++;
      used.add(c);
    }
    out.set(g.id, c);
  }
  return groups.map(g => ({ ...g, color: out.get(g.id) }));
}

const tooLarge = doc => Buffer.byteLength(JSON.stringify(doc)) > MAX_BYTES;

const totals = s => ({
  groups: s.groups.length,
  enrollments: s.people.reduce((n, p) => n + p.groups.length, 0),
  attendees: s.people.filter(p => p.attendee).length,
});

// A short read from Planning Center must not replace good data.
function refusal(previous, next) {
  for (const k of ['groups', 'enrollments', 'attendees']) {
    if (!next[k]) return `no ${k}`;
    if (previous && next[k] < previous[k] / 2) return `${k} fell by more than half`;
  }
  return null;
}

class BusyError extends Error {
  constructor() {
    super('small-groups: another sync is running');
    this.code = 'small-groups/busy';
  }
}

async function syncSmallGroups(db, FieldValue, { churchId, appId, secret, source, now = Date.now(), load = loadSmallGroups, attend = loadAttendance, lookup }) {
  const p = paths(churchId), runId = randomUUID();
  const syncRef = db.doc(p.sync);
  const settings = await db.runTransaction(async tx => {
    const d = (await tx.get(syncRef)).data();
    if (!d?.groupType || !d?.listId || !Array.isArray(d.excludeGroupIds)) throw new Error('small-groups: not configured');
    if (d.runId && now - (d.lockedAt || 0) < LOCK_MS) throw new BusyError();
    tx.update(syncRef, { runId, lockedAt: now });
    return d;
  });
  try {
    const all = makeClient(appId, secret);
    const loaded = await load({
      all,
      groupType: settings.groupType, excludeGroupIds: settings.excludeGroupIds, listId: settings.listId,
    });
    let outage = false;
    const placed = await placePeople(loaded, async addresses => {
      const r = await cachedGeocode(db, churchId, addresses, now, lookup);
      outage = r.outage;
      return r.result;
    });
    const counts = totals(placed);
    // Attendance must not hold up the map: if it fails, the last good one stays.
    let attendance = null;
    try {
      const old = source === 'refresh' ? (await db.doc(p.attendance).get()).data() : null;
      attendance = await attend({ all, groups: placed.groups, people: placed.people, previous: old?.groups, now });
      if (tooLarge(attendance)) throw new Error('small-groups: attendance too large');
    } catch (err) {
      attendance = null;
      console.warn('small-groups: attendance not updated:', err.message); // a status code, never a name
    }
    await db.runTransaction(async tx => {
      const lock = await tx.get(syncRef);
      const prevSnap = await tx.get(db.doc(p.current));
      const log = (await tx.get(db.doc(p.changes))).data();
      const oldAttendance = (await tx.get(db.doc(p.attendance))).data();
      if (lock.get('runId') !== runId) throw new BusyError();
      const previous = prevSnap.exists ? prevSnap.data() : null;
      const no = refusal(previous?.counts, counts);
      if (no) throw new Error(`small-groups: not published, ${no}`);
      const doc = { groups: assignColors(previous?.groups, placed.groups), people: placed.people, counts, listRefreshed: placed.listRefreshed || null };
      if (tooLarge(doc)) throw new Error('small-groups: not published, snapshot too large');
      tx.set(db.doc(p.current), { ...doc, updatedAt: FieldValue.serverTimestamp() });
      const at = new Date(now).toISOString(), keep = new Date(now - KEEP_CHANGES_MS).toISOString();
      const changes = {
        since: log?.since || previous?.updatedAt?.toDate().toISOString() || at,
        entries: [...(log?.entries || []).filter(e => e.at >= keep), ...(previous ? diffSnapshots(previous, doc, at) : [])],
      };
      while (tooLarge(changes)) changes.entries.splice(0, 100);
      tx.set(db.doc(p.changes), changes);
      if (attendance) tx.set(db.doc(p.attendance), { ...attendance, updatedAt: FieldValue.serverTimestamp() });
      else if (oldAttendance) tx.update(db.doc(p.attendance), { groups: trimAttendance(oldAttendance.groups, doc.people) });
      tx.set(db.doc(p.status), { ok: true, source, outage, attendance: !!attendance, at: FieldValue.serverTimestamp() });
      tx.update(syncRef, { runId: null, lockedAt: 0 });
    });
    return { ...counts, people: placed.people.length, mapped: placed.people.filter(x => x.lat !== undefined).length, outage, attendance: !!attendance };
  } catch (err) {
    // Release only our own lock, and tell the page the last try failed.
    await db.runTransaction(async tx => {
      if ((await tx.get(syncRef)).get('runId') !== runId) return;
      tx.update(syncRef, { runId: null, lockedAt: 0 });
      tx.set(db.doc(p.status), { ok: false, source, at: FieldValue.serverTimestamp() });
    }).catch(() => {});
    throw err;
  }
}

module.exports = { paths, canUseSmallGroups, cachedGeocode, assignColors, refusal, syncSmallGroups };
