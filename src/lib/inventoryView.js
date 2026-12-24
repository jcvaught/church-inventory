// COH-018 — pure helpers shared by the Items and Supplies screens.

/** Search covers what the search box promises: name, ID, location, Space and tags. */
export function matchesSearch(record, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  return [record.description, record.itemId, record.supplyId, record.location, record.roomName, ...(record.tags || [])]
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
