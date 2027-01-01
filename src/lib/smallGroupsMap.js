// Small Groups Hub: what the map shows. Pure, so it can be tested without a map.

// Orange is kept for people in no group. Each group's number comes from the server.
export const OUTSIDE = '#D95F1E';
export const GROUP_COLORS = ['#1F66D1', '#B3123A', '#1B8A4B', '#7A2FC4', '#A39A00', '#16A3C4', '#E0359A', '#1B2A4A', '#8CCF2F', '#7A4526', '#F7A8CF', '#6D7680', '#0C5C55', '#B9A2F5', '#F2CF2E'];
export const groupColor = (group) => GROUP_COLORS[(group?.color || 0) % GROUP_COLORS.length];

export const NO_FILTERS = { view: 'all', groups: [], near: false, age: '', status: '', membership: '' };
export const isMapped = (p) => typeof p.lat === 'number';
export const householdKey = (p) => p.household || `person-${p.id}`;

export function matches(p, f) {
  if (p.missing) return false;
  const inGroup = p.groups.length > 0;
  if (f.groups.length) {
    if (inGroup ? !p.groups.some(g => f.groups.includes(g)) : !f.near) return false;
  } else if ((f.view === 'in' && !inGroup) || (f.view === 'out' && inGroup)) return false;
  if (f.age && (f.age === 'child') !== p.child) return false;
  if (!inGroup && f.status && p.status !== f.status) return false;
  return !f.membership || p.membership === f.membership;
}

// A plain click picks one group (again: none). `add` keeps the others.
export function pickGroup(f, id, add) {
  const had = f.groups.includes(id);
  let groups;
  if (add) groups = had ? f.groups.filter(g => g !== id) : [...f.groups, id];
  else groups = had && f.groups.length === 1 ? [] : [id];
  return { ...f, groups, view: 'all' };
}

export function atSameSpot(people) {
  const spots = new Map();
  for (const p of people) {
    const k = `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
    if (!spots.has(k)) spots.set(k, []);
    spots.get(k).push(p);
  }
  return [...spots.values()].sort((a, b) => b.length - a.length);
}

// [color, share of the dot], counting each person once.
export function slices(people, f, colorOf) {
  const share = new Map();
  for (const p of people) {
    const shown = f.groups.length ? p.groups.filter(g => f.groups.includes(g)) : p.groups;
    const colors = shown.length ? shown.map(colorOf) : [OUTSIDE];
    for (const c of colors) share.set(c, (share.get(c) || 0) + 1 / colors.length / people.length);
  }
  return [...share];
}

export function byHousehold(people) {
  const homes = new Map();
  for (const p of people) if (!homes.has(householdKey(p))) homes.set(householdKey(p), p.householdName || p.name);
  return [...homes].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export function summarize(people) {
  const inGroup = people.filter(p => p.groups.length).length;
  const outside = people.filter(p => !p.groups.length);
  return { total: people.length, inGroup, outside: outside.length, outsideHomes: byHousehold(outside).length };
}

export function overview(data) {
  const people = data.people, attendees = people.filter(p => p.attendee);
  return {
    groups: data.groups.length,
    inGroup: people.filter(p => p.groups.length).length,
    outside: people.filter(p => !p.groups.length).length,
    rate: attendees.length ? attendees.filter(p => p.groups.length).length / attendees.length : 0,
    toFix: people.filter(p => !isMapped(p) && p.reason !== 'Lookup unavailable').length,
    waiting: people.filter(p => p.reason === 'Lookup unavailable').length,
  };
}
