// COH-018 — pure helpers shared by the Items and Supplies screens.

/** Search covers what the search box promises: name, ID, location, spot, Space, tags and notes. */
export function matchesSearch(record, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  return [record.description, record.itemId, record.supplyId, record.location, record.spot, record.roomName, record.notes, ...(record.tags || [])]
    .some(v => String(v ?? '').toLowerCase().includes(q));
}

/** A remembered filter whose option is gone (a deleted location, say) would hide
 *  everything while its dropdown reads "All", so it counts as All. */
export function liveFilter(saved, options, all) {
  return options.includes(saved) ? saved : all;
}

/** Location after linking a Space: never replaces a chosen one, and only fills a
 *  blank when the Space's name is one of the church's locations. */
export function locationForSpace(current, roomName, locations) {
  if (current) return current;
  const name = (roomName || '').trim().toLowerCase();
  return (name && locations.find(l => l.trim().toLowerCase() === name)) || '';
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** A–Z by description. Applied in the store, so every list and picker follows. */
export function sortByName(records) {
  return [...records].sort((a, b) => collator.compare(a.description || '', b.description || '')
    || collator.compare(a.itemId || a.supplyId || '', b.itemId || b.supplyId || ''));
}

const tidy = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');

/** The spots already used in one location, A–Z, one spelling each. */
export function spotsAt(records, location) {
  const seen = new Map();
  for (const r of records) {
    const spot = tidy(r.spot);
    if (spot && (r.location || '') === (location || '') && !seen.has(spot.toLowerCase())) seen.set(spot.toLowerCase(), spot);
  }
  return [...seen.values()].sort(collator.compare);
}

/** A typed spot takes the spelling this location already uses, so "Cabinet top" and
 *  "Cabinet Top" stay one place. `skipIds` are the records being changed: they do not
 *  vote, which is what lets their own capitals be corrected. */
export function canonicalSpot(typed, records, location, skipIds = []) {
  const spot = tidy(typed);
  const others = spotsAt(records.filter(r => !skipIds.includes(r._docId)), location);
  return others.find(s => s.toLowerCase() === spot.toLowerCase()) || spot;
}

/** "Storage · Metal Cabinet Two", or whichever half exists. */
export function placeText(record) {
  return [record.location, record.spot].filter(Boolean).join(' · ');
}

const SKIP_WORDS = new Set(['a', 'an', 'the', 'of', 'in', 'for', 'and', 'or', 'to']);
/** Next free ID from the first usable word: "5* Foot Ladder" → FOO-001. Pass items AND
 *  supplies, so a record moved between the two lists never meets its ID already taken. */
export function generateId(description, records) {
  const prefix = (description || '').trim().split(/\s+/)
    .filter(w => !SKIP_WORDS.has(w.toLowerCase()))
    .map(w => w.replace(/[^a-zA-Z0-9]/g, ''))
    .find(w => w.length >= 2)?.slice(0, 3).toUpperCase();
  if (!prefix) return '';
  const re = new RegExp('^' + prefix + '-(\\d+)$', 'i');
  let max = 0;
  for (const r of records) for (const id of [r.itemId, r.supplyId]) {
    const m = String(id ?? '').match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return prefix + '-' + String(max + 1).padStart(3, '0');
}

const PLACE_KEYS = ['location', 'spot', 'roomDocId', 'roomName', 'tags', 'ministry'];
/** An Edit form's updates without the place, ministry and tags the user left alone. Sending the
 *  opened values back would undo a rename or move made while the form was open. */
export function changedPlace(updates, opened) {
  const same = (k) => JSON.stringify(updates[k] ?? '') === JSON.stringify(opened[k] ?? (k === 'tags' ? [] : ''));
  return Object.fromEntries(Object.entries(updates).filter(([k]) => !PLACE_KEYS.includes(k) || !same(k)));
}
