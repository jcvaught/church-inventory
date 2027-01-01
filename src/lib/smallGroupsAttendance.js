// Small Groups Hub: attendance and changes, as facts only. Nothing here marks,
// scores or picks out anyone; the order is by name unless staff sort it.

const DAY = 86400000;
export const daysAgo = (days, now = Date.now()) => new Date(now - days * DAY).toISOString();
const inAge = (p, age) => !p.missing && (!age || (age === 'child') === !!p.child);
const recorded = (attendance, g) => (attendance?.groups?.[g] || []).filter(m => m.total > 0);

// By last name, then the whole name.
export const byName = (a, b) => (a.lastName || a.name).localeCompare(b.lastName || b.name) || a.name.localeCompare(b.name);

// One row per person per group. "of" counts meetings with attendance since they
// joined, plus any they came to before that, so present is never more than of.
export function personRows(data, attendance, { from, group = '', age = '' }) {
  const names = new Map(data.groups.map(g => [g.id, g.name]));
  const rows = [];
  for (const p of data.people) {
    if (!inAge(p, age)) continue;
    for (const g of p.groups) {
      if (group && g !== group) continue;
      const joined = p.joined?.[g] || null;
      const counted = recorded(attendance, g).filter(m => m.present.includes(p.id) || !joined || m.at >= joined);
      const came = counted.filter(m => m.present.includes(p.id));
      rows.push({
        key: `${p.id}-${g}`, id: p.id, name: p.name, lastName: p.last, child: !!p.child, leader: p.leads.includes(g),
        group: g, groupName: names.get(g) || '', joined,
        last: came.reduce((a, m) => (m.at > a ? m.at : a), ''),
        counted: counted.length,
        of: counted.filter(m => m.at >= from).length, present: came.filter(m => m.at >= from).length,
      });
    }
  }
  return rows;
}

// Never marked present sorts as the longest ago. Someone with nothing to count
// always goes last, whichever way the column is sorted.
export function sortRows(rows, key = 'name', down = false) {
  const tie = (a, b) => byName(a, b) || a.groupName.localeCompare(b.groupName);
  const value = { last: r => r.counted, present: r => r.of }[key];
  const way = down ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (value && !value(a) !== !value(b)) return value(a) ? -1 : 1;
    const c = key === 'name' ? tie(a, b) : key === 'present' ? (a.of && b.of ? a.present / a.of - b.present / b.of : 0) : key === 'group' ? a.groupName.localeCompare(b.groupName) : (a[key] || '').localeCompare(b[key] || '');
    return c * way || tie(a, b);
  });
}

// People marked present who are not on the group's roster now: visitors, and
// people who have left. `visitor` is how they were marked the last time.
export function alsoCame(data, attendance, group, from) {
  const known = new Map(data.people.filter(p => !p.missing).map(p => [p.id, p])), rows = new Map();
  for (const m of recorded(attendance, group).filter(x => x.at >= from)) {
    for (const id of m.present) {
      const p = known.get(id), n = attendance.names?.[id];
      if (data.people.some(x => x.id === id && x.groups.includes(group))) continue;
      if (!rows.has(id)) {
        rows.set(id, { id, name: p?.name || [n?.first, n?.last].filter(Boolean).join(' ') || 'Unknown record', lastName: p?.last || n?.last, dates: [], latest: '' });
      }
      const r = rows.get(id);
      r.dates.push(m.at);
      if (m.at > r.latest) { r.latest = m.at; r.visitor = (m.guests || []).includes(id); }
    }
  }
  for (const r of rows.values()) r.dates.sort().reverse();
  return [...rows.values()].sort(byName);
}

export function groupRows(data, attendance, from) {
  return data.groups.map(g => {
    const all = attendance?.groups?.[g.id] || [], held = all.filter(m => m.at >= from), marked = held.filter(m => m.total > 0);
    return {
      id: g.id, name: g.name, members: data.people.filter(p => p.groups.includes(g.id)).length,
      last: recorded(attendance, g.id).reduce((a, m) => (m.at > a ? m.at : a), ''),
      recorded: marked.length, meetings: held.length,
      average: marked.length ? marked.reduce((n, m) => n + m.total, 0) / marked.length : null,
    };
  });
}

// Joins come from Planning Center's own dates, so they reach back before we
// began comparing. Everything else comes from the saved comparisons.
export function changesSince(data, changes, from) {
  const newest = (a, b) => b.at.localeCompare(a.at) || byName({ name: a.name || a.groupName, lastName: a.lastName }, { name: b.name || b.groupName, lastName: b.lastName });
  const names = new Map(data.groups.map(g => [g.id, g.name]));
  const joined = data.people.flatMap(p => Object.entries(p.joined || {}).filter(([, at]) => at >= from)
    .map(([g, at]) => ({ at, type: 'joined', person: p.id, name: p.name, lastName: p.last, group: g, groupName: names.get(g) || '' })));
  const log = (changes?.entries || []).filter(e => e.at >= from);
  const of = (...types) => log.filter(e => types.includes(e.type)).sort(newest);
  return {
    joined: joined.sort(newest), left: of('left'), leaders: of('leader_on', 'leader_off'),
    groups: of('group_on', 'group_off', 'group_empty'), listOn: of('list_on'), listOff: of('list_off'),
  };
}
