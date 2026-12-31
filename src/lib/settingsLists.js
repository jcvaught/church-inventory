// COH-020 — pure rules for editing the Settings lists (Locations, Ministries, Tags).
// The store applies them to the CURRENT list inside a transaction (hooks/useSettingsLists.js).

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The entry already in the list under this name, whatever its capitals. */
export function findEntry(list, value, except = null) {
  return list.find(e => e !== except && same(e, value));
}

/** The name a rename ends up with: an existing entry's own spelling (a merge, or the
 *  second run of a rename that was interrupted), else what was typed. */
export function renameTarget(list, from, to) {
  return findEntry(list, to, from) || to.trim();
}

/** Step 1 of a rename: the new name joins the list beside the old one, which stays
 *  until every record has moved. */
export function withTarget(list, from, target) {
  return list.includes(target) ? list : list.flatMap(e => (e === from ? [from, target] : [e]));
}

/** What a rename changes on one record, or null when it is not affected. Ministries are
 *  stored as one name (`ministry`) or a list (people: `ministries`, managers: `managedMinistries`). */
export function renameOnRecord(key, record, from, to) {
  if (from === to) return null;
  if (key === 'locations') return record.location === from ? { location: to } : null;
  if (key === 'tags') return swapIn(record, 'tags', from, to);
  if (key === 'ministries') {
    const updates = { ...(record.ministry === from && { ministry: to }), ...swapIn(record, 'ministries', from, to), ...swapIn(record, 'managedMinistries', from, to) };
    return Object.keys(updates).length ? updates : null;
  }
  return null;
}
function swapIn(record, field, from, to) {
  const list = record[field];
  return Array.isArray(list) && list.includes(from) ? { [field]: [...new Set(list.map(v => (v === from ? to : v)))] } : null;
}

/** Why an entry cannot be removed yet, or null when nothing uses it. */
export function inUseReason(entry, items, supplies, people = []) {
  const total = items.length + supplies.length + people.length;
  if (!total) return null;
  const n = (count, word) => (count ? `${count} ${word}${count === 1 ? '' : 's'}` : '');
  const retired = items.filter(i => i.status === 'Disposed').length;
  const itemText = n(items.length, 'item') + (retired ? ` (${retired} retired)` : '');
  const archived = people.filter(p => p.active === false).length;
  const peopleText = people.length ? `${people.length} ${people.length === 1 ? 'person' : 'people'} in People Access${archived ? ` (${archived} archived)` : ''}` : '';
  const parts = [itemText, supplies.length === 1 ? '1 supply' : supplies.length ? `${supplies.length} supplies` : '', peopleText].filter(Boolean);
  const used = parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(' and ');
  return `"${entry}" is still used by ${used}, so it was not removed. Change ${total === 1 ? 'that record' : 'those records'} first, or rename "${entry}" to another entry to move everything there.`;
}

/** A half-finished audit keeps the location name it started with. When that name has
 *  left the list (renamed, perhaps on another device), follow the audited items to
 *  where most of them are now. */
export function followLocation(saved, locations, items, auditedIds) {
  if (!saved || locations.includes(saved)) return saved;
  const tally = new Map();
  for (const i of items) {
    if (auditedIds.includes(i._docId) && locations.includes(i.location)) tally.set(i.location, (tally.get(i.location) || 0) + 1);
  }
  return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] || saved;
}
