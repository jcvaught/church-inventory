// Small Groups Hub: read groups, rosters and attendees from Planning Center and
// place them on a map. Plan: docs/SMALL-GROUPS-HUB-PLAN-2026-12-31.md.
//
// Nothing here logs or throws a name, address or request URL: errors carry a
// status code only, because this data is home addresses.

const PCO = 'https://api.planningcenteronline.com';
const CENSUS_BATCH = 'https://geocoding.geo.census.gov/geocoder/locations/addressbatch';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeClient(appId, secret, fetchImpl = fetch) {
  const headers = { Authorization: 'Basic ' + Buffer.from(`${appId}:${secret}`).toString('base64') };
  async function page(url) {
    let status = 0;
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await fetchImpl(url, { headers });
      if (res.ok) return res.json();
      status = res.status;
      if (status === 429) await sleep(Math.max(1, parseInt(res.headers.get('retry-after') || '5', 10)) * 1000);
      else if (status >= 502 && status <= 504) await sleep(2000 * (attempt + 1));
      else break;
    }
    throw new Error(`small-groups: Planning Center returned ${status}`);
  }
  // Follows every page; any failed page fails the whole read.
  return async function all(path) {
    const data = [], included = [];
    let url = `${PCO}/${path}`;
    while (url) {
      const p = await page(url);
      data.push(...(p.data || []));
      included.push(...(p.included || []));
      url = p.links?.next || null;
    }
    return { data, included };
  };
}

// ── Addresses ───────────────────────────────────────────────────────────────
const clean = v => String(v || '').replace(/[\r\n",]+/g, ' ').replace(/\s+/g, ' ').trim();

function classifyAddress(a) {
  if (!a) return { reason: 'No address' };
  const street = clean(a.street_line_1), city = clean(a.city), state = clean(a.state), zip = clean(a.zip).slice(0, 5);
  if (!street && !city && !zip) return { reason: 'No address' };
  if (/\bp\.?\s*o\.?\s*box\b/i.test(street)) return { reason: 'PO box' };
  if (!/^\d/.test(street) || !(zip || (city && state))) return { reason: 'Incomplete address' };
  return { street, city, state, zip, key: [street, city, state, zip].join('|').toLowerCase() };
}

const DIRECTION = /^(n|s|e|w|ne|nw|se|sw|north|south|east|west|northeast|northwest|southeast|southwest)$/;
const streetWord = s => clean(s).toLowerCase().replace(/[.']/g, '').split(' ').slice(1).find(w => !DIRECTION.test(w)) || '';

// The geocoder can return a near miss. Same house number and street word, plus
// the same ZIP or city, or it is not accepted.
function acceptMatch(asked, matched) {
  const [street = '', city = '', state = '', zip = ''] = String(matched).split(',').map(x => x.trim());
  if (street.split(' ')[0] !== asked.street.split(' ')[0].replace(/\D+$/, '')) return false;
  if (streetWord(street) !== streetWord(asked.street)) return false;
  if (asked.state.length === 2 && asked.state.toUpperCase() !== state.toUpperCase()) return false;
  return (!!asked.zip && asked.zip === zip) || (!!asked.city && asked.city.toUpperCase() === city.toUpperCase());
}

function parseCsvLine(line) {
  const out = [];
  let cur = '', quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

// Sends addresses only, in the request body, labelled with a row number.
// Returns Map(key -> {lat, lng} | {reason}).
async function geocode(addresses, fetchImpl = fetch) {
  const rows = [...new Map(addresses.map(a => [a.key, a])).values()];
  const result = new Map();
  if (!rows.length) return result;
  const csv = rows.map((a, i) => [i, a.street, a.city, a.state, a.zip].map(v => `"${v}"`).join(',')).join('\n');
  const form = new FormData();
  form.append('benchmark', 'Public_AR_Current');
  form.append('addressFile', new Blob([csv], { type: 'text/csv' }), 'addresses.csv');
  const res = await fetchImpl(CENSUS_BATCH, { method: 'POST', body: form, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`small-groups: geocoder returned ${res.status}`);
  for (const line of (await res.text()).split('\n')) {
    const f = parseCsvLine(line.trim());
    const asked = rows[Number(f[0])];
    if (f[0] === '' || !asked) continue;
    if (f[2] === 'Match') {
      const [lng, lat] = String(f[5]).split(',').map(Number);
      const ok = Number.isFinite(lat) && Number.isFinite(lng) && acceptMatch(asked, f[4]);
      result.set(asked.key, ok ? { lat, lng } : { reason: 'Address unclear' });
    } else result.set(asked.key, { reason: f[2] === 'Tie' ? 'Address unclear' : 'Address not found' });
  }
  for (const a of rows) if (!result.has(a.key)) result.set(a.key, { reason: 'Lookup unavailable' });
  return result;
}

// ── Snapshot ────────────────────────────────────────────────────────────────
// Pure: Planning Center records in, map data out.
function assemble({ groups, memberships, attendeeIds, people, households, addresses }) {
  const attendee = new Set(attendeeIds);
  const groupsOf = new Map();
  for (const m of memberships) {
    if (!groupsOf.has(m.personId)) groupsOf.set(m.personId, new Map());
    groupsOf.get(m.personId).set(m.groupId, m);
  }
  const joinedOf = id => (groupsOf.has(id)
    ? { joined: Object.fromEntries([...groupsOf.get(id)].filter(([, m]) => m.joinedAt).map(([g, m]) => [g, m.joinedAt])) } : {});
  const byId = new Map(people.map(p => [p.id, p]));
  const primaryContact = new Map(households.map(h => [h.id, h.attributes?.primary_contact_id]));
  const householdName = new Map(households.map(h => [h.id, h.attributes?.name]));
  const addressById = new Map(addresses.map(a => [a.id, a.attributes]));
  const rel = (p, name) => (p.relationships?.[name]?.data || []).map(x => x.id);

  const ownAddress = p => {
    const list = rel(p, 'addresses').map(i => addressById.get(i)).filter(Boolean);
    return list.find(a => a.primary) || list[0] || null;
  };
  const homeOf = p => {
    const ids = rel(p, 'households').sort((a, b) => Number(a) - Number(b));
    return ids.find(i => String(primaryContact.get(i)) === p.id) || ids[0] || null;
  };

  const membersOf = new Map();
  for (const p of people) for (const h of rel(p, 'households')) {
    if (!membersOf.has(h)) membersOf.set(h, []);
    membersOf.get(h).push(p);
  }

  const out = [];
  for (const id of new Set([...attendee, ...groupsOf.keys()])) {
    const p = byId.get(id);
    if (!p) { out.push({ id, name: 'Unknown record', missing: true, groups: [...(groupsOf.get(id)?.keys() || [])], attendee: attendee.has(id), ...joinedOf(id) }); continue; }
    const hh = homeOf(p);
    const allHouseholds = rel(p, 'households');
    const enrolled = groupsOf.has(id);
    const someoneEnrolled = allHouseholds.some(h => membersOf.get(h).some(m => groupsOf.has(m.id)));
    // A person with no address of their own lives where their household does.
    const contact = hh && byId.get(String(primaryContact.get(hh)));
    const own = ownAddress(p);
    out.push({
      id, name: p.attributes.name, last: p.attributes.last_name || '', child: !!p.attributes.child,
      membership: p.attributes.membership || 'Not set',
      attendee: attendee.has(id),
      groups: [...(groupsOf.get(id)?.keys() || [])],
      leads: [...(groupsOf.get(id) || [])].filter(([, m]) => m.role === 'leader').map(([g]) => g),
      ...joinedOf(id),
      household: hh, householdName: householdName.get(hh) || p.attributes.name,
      status: enrolled ? 'enrolled' : !hh ? 'unknown' : someoneEnrolled ? 'partly' : 'none',
      address: own || (contact ? ownAddress(contact) : null),
    });
  }
  return { groups, people: out };
}

async function loadSmallGroups({ all, groupType, excludeGroupIds, listId }) {
  const g = await all('groups/v2/groups?per_page=100&include=group_type');
  const typeName = new Map(g.included.filter(x => x.type === 'GroupType').map(x => [x.id, x.attributes.name]));
  const groups = g.data
    .filter(x => !x.attributes.archived_at && typeName.get(x.relationships?.group_type?.data?.id) === groupType && !excludeGroupIds.includes(x.id))
    .map(x => ({ id: x.id, name: x.attributes.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const memberships = [];
  for (const grp of groups) {
    const m = await all(`groups/v2/groups/${grp.id}/memberships?per_page=100`);
    for (const x of m.data) {
      const personId = x.relationships?.person?.data?.id;
      if (!personId) throw new Error('small-groups: a membership has no person');
      memberships.push({ groupId: grp.id, personId, role: x.attributes.role, joinedAt: x.attributes.joined_at || null });
    }
  }
  const list = (await all('people/v2/lists?per_page=100')).data.find(x => x.id === listId);
  if (!list) throw new Error('small-groups: the attendee list was not found');
  const attendeeIds = (await all(`people/v2/lists/${listId}/people?per_page=100`)).data.map(x => x.id);
  if (!groups.length || !memberships.length || !attendeeIds.length) throw new Error('small-groups: an empty source list, nothing published');
  // One pass over everyone gives every household's full membership.
  const p = await all('people/v2/people?per_page=100&include=addresses,households');
  const snapshot = assemble({
    groups, memberships, attendeeIds, people: p.data,
    households: p.included.filter(x => x.type === 'Household'),
    addresses: p.included.filter(x => x.type === 'Address'),
  });
  return { ...snapshot, listRefreshed: list.attributes?.refreshed_at || null };
}

// ── Attendance (COH-022) ─────────────────────────────────────────────────────
const DAY = 24 * 60 * 60 * 1000;
const ATTENDANCE_DAYS = 365;
const SETTLED_DAYS = 45;

// Past meetings of the last year and who was marked present, whether or not they
// are on the roster now. total 0 means no one was marked. `guests` were marked as
// visitors; `visitors` is a bare count the leader typed. Of each person only the
// name is kept: Planning Center also sends contact details, which are dropped.
// With `previous`, meetings older than 45 days that have attendance are not read again.
async function loadAttendance({ all, groups, previous, now = Date.now() }) {
  const since = new Date(now - ATTENDANCE_DAYS * DAY).toISOString();
  const settled = now - SETTLED_DAYS * DAY;
  const out = {}, seen = new Map(), names = {};
  for (const g of groups) {
    const known = new Map((previous?.groups?.[g.id] || []).map(m => [m.id, m]));
    const events = (await all(`groups/v2/groups/${g.id}/events?per_page=100&where[starts_at][gte]=${since}`)).data
      .filter(e => !e.attributes.canceled && e.attributes.starts_at >= since && Date.parse(e.attributes.starts_at) <= now);
    out[g.id] = [];
    for (const e of events) {
      const at = e.attributes.starts_at, visitors = e.attributes.visitors_count ?? null, old = known.get(e.id);
      if (old?.total && old.at === at && Date.parse(at) < settled) { out[g.id].push({ ...old, visitors }); continue; }
      const r = await all(`groups/v2/events/${e.id}/attendances?per_page=100&include=person`);
      for (const x of r.included || []) if (x.type === 'Person') seen.set(x.id, { first: x.attributes.first_name || '', last: x.attributes.last_name || '' });
      const marked = r.data.filter(a => a.attributes.attended);
      const ids = list => list.map(a => a.relationships?.person?.data?.id).filter(Boolean);
      out[g.id].push({ id: e.id, at, visitors, total: marked.length, present: ids(marked), guests: ids(marked.filter(a => a.attributes.role === 'visitor')) });
    }
    out[g.id].sort((a, b) => b.at.localeCompare(a.at));
  }
  for (const id of new Set(Object.values(out).flat().flatMap(m => m.present))) {
    const n = seen.get(id) || previous?.names?.[id];
    if (n) names[id] = n;
  }
  return { since, groups: out, names };
}

// ── What changed (COH-022) ───────────────────────────────────────────────────
// Planning Center keeps no record of who left, so each sync is compared with
// the one before. Joins are not listed: `joined` already has them.
function diffSnapshots(before, after, at) {
  const out = [];
  const had = new Map(before.groups.map(g => [g.id, g.name])), has = new Map(after.groups.map(g => [g.id, g.name]));
  const size = (s, id) => s.people.filter(p => p.groups.includes(id)).length;
  for (const [id, name] of has) if (!had.has(id)) out.push({ at, type: 'group_on', group: id, groupName: name, count: size(after, id) });
  for (const [id, name] of had) if (!has.has(id)) out.push({ at, type: 'group_off', group: id, groupName: name, count: size(before, id) });
  // A whole roster gone at once is a group wound down or a bad read, not that
  // many people leaving: one entry for the group.
  const emptied = new Set([...has.keys()].filter(id => had.has(id) && size(before, id) > 1 && !size(after, id)));
  for (const id of emptied) out.push({ at, type: 'group_empty', group: id, groupName: has.get(id), count: size(before, id) });
  const was = new Map(before.people.map(p => [p.id, p])), is = new Map(after.people.map(p => [p.id, p]));
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    const a = was.get(id), b = is.get(id);
    const known = b && !b.missing ? b : a || b;
    const who = { at, person: id, name: known.name, lastName: known.last || '' };
    for (const g of a?.groups || []) {
      if (!has.has(g) || emptied.has(g)) continue;
      const where = { group: g, groupName: has.get(g) };
      if (!b?.groups.includes(g)) { out.push({ ...who, type: 'left', ...where, joined: a.joined?.[g] || null }); continue; }
      if (a.missing || b.missing) continue;
      const led = a.leads.includes(g), leads = b.leads.includes(g);
      if (led !== leads) out.push({ ...who, type: leads ? 'leader_on' : 'leader_off', ...where });
    }
    if (!!a?.attendee !== !!b?.attendee) out.push({ ...who, type: b?.attendee ? 'list_on' : 'list_off' });
  }
  return out;
}

// Adds lat/lng, or the reason a person is not on the map.
async function placePeople(snapshot, geocodeImpl = geocode) {
  const parsed = snapshot.people.map(p => (p.missing ? { reason: 'Record not found' } : classifyAddress(p.address)));
  const found = await geocodeImpl(parsed.filter(a => a.key));
  const people = snapshot.people.map((p, i) => {
    const { address, ...rest } = p;
    const spot = parsed[i].key ? found.get(parsed[i].key) : parsed[i];
    return spot.lat !== undefined ? { ...rest, lat: spot.lat, lng: spot.lng } : { ...rest, reason: spot.reason };
  });
  return { ...snapshot, people };
}

module.exports = { makeClient, classifyAddress, acceptMatch, geocode, assemble, loadSmallGroups, placePeople, loadAttendance, diffSnapshots };
