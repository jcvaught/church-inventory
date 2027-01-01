import { localDateStr } from './date.js';
import { itemStock } from '../lib/itemStock.js';
import { reservedQty } from '../lib/equipmentBooking.js';

/** One CSV cell. Text starting with = + - @ (or a tab/return) is a formula to a
 *  spreadsheet, so it gets a leading apostrophe and stays text. Numbers are left alone. */
export function csvCell(value) {
  if (value == null) return '';
  if (typeof value === 'number') return String(value);
  let s = Array.isArray(value) ? value.join('; ') : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csvTable = (cols, records) =>
  [cols.join(','), ...records.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\n');

export const itemsCSV = (items) => csvTable(['itemId','description','location','spot','roomName','ministry','quantity','available','inRepair','status','condition','tags','assignedTo','checkOutDate','expectedReturn','notes'],
  items.map(i => { const { quantity, free, repairQty } = itemStock(i); return { ...i, quantity, available: free, inRepair: repairQty }; }));
export const suppliesCSV = (supplies) => csvTable(['supplyId','description','location','spot','roomName','ministry','quantity','minQuantity','unit','tags','notes'], supplies);

export function exportItemsCSV(items) {
  const csv = itemsCSV(items);
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([csv], {type:'text/csv'})),
    download: `inventory-${localDateStr(new Date())}.csv`
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

export function exportSuppliesCSV(supplies) {
  const csv = suppliesCSV(supplies);
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([csv], {type:'text/csv'})),
    download: `supplies-${localDateStr(new Date())}.csv`
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

export function exportAccessRecordsCSV(records) {
  const cols = ['personName','type','completedDate','expiryDate','ministry','notes',
                 'keyIdentifier','returnedDate','certType','issuingOrganization','requirementName','recordedByName'];
  const csv = csvTable(cols, records || []);
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([csv], {type:'text/csv'})),
    download: `people-access-${localDateStr(new Date())}.csv`
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

// `filename` lets a caller name a differently-scoped export — COH-007's archive
// view exports its filtered ARCHIVED rows, and a file called `tasks-<date>.csv`
// sitting next to the active-board export would be indistinguishable from it.
export function exportTasksCSV(tasks, { filename } = {}) {
  const cols = ['taskNumber','name','description','priority','status','visibility','ministry','dueDate','recurrence','estimatedHours','actualHours','assignees','tags','notes','createdByName','createdAt','completedAt'];
  const header = cols.join(',');
  const rows = (tasks || []).map(t => cols.map(c => {
    let v = t[c];
    if (c === 'assignees') v = (t.assignees || []).map(a => a.name).join('; ');
    if (c === 'tags') v = (t.tags || []).join('; ');
    return csvCell(v);
  }).join(','));
  const csv = [header, ...rows].join('\n');
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })),
    download: filename || `tasks-${localDateStr(new Date())}.csv`
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

// Shepherd Hub — contact/shepherding list for an elder's flock (or any filtered
// view). Contact fields only by design — no medical notes, no pastoral notes
// (keeps the export consistent with the elders' privacy promise). `elderName`
// maps an elder key → display name; `label` seeds the filename.
export function exportShepherdPeopleCSV(people, { elderName, label } = {}) {
  const header = ['Name', 'Email', 'Phone', 'Address', 'Status', 'Membership', 'Assigned Elder(s)'].join(',');
  const rows = (people || []).map(p => {
    const emails = (p.emails || []).map(e => e.address).filter(Boolean).join('; ');
    const phones = (p.phones || []).map(ph => ph.number).filter(Boolean).join('; ');
    const ad = (p.addresses || [])[0];
    const address = ad ? [ad.street, ad.city, ad.state, ad.zip].filter(Boolean).join(', ') : '';
    const elders = (p.elderKeys || []).map(k => (elderName ? elderName(k) : k)).join('; ');
    return [p.name, emails, phones, address, p.status, p.membership, elders].map(csvCell).join(',');
  });
  const csv = [header, ...rows].join('\n');
  const safe = (label || 'shepherd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })),
    download: `${safe}-${localDateStr(new Date())}.csv`,
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

export function exportReservationsCSV(reservations) {
  const header = 'resourceType,resource,itemId,quantity,eventName,eventDate,returnDate,purpose,ministry,status,requestedByName,approvedByName,notes';
  const rows = reservations.map(r => {
    const isRoom = r.resourceType === 'room';
    const cells = [
      isRoom ? 'Space' : 'Equipment',
      isRoom ? (r.roomName || '') : (r.itemDesc || ''),
      isRoom ? '' : (r.itemId || ''),
      isRoom ? '' : reservedQty(r),
      r.eventName || '', r.eventDate || '', r.returnDate || '',
      r.purpose || '', r.ministry || '', r.status || '',
      r.requestedByName || '', r.approvedByName || '', r.notes || '',
    ];
    return cells.map(csvCell).join(',');
  });
  const csv = [header, ...rows].join('\n');
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([csv], {type:'text/csv'})),
    download: `reservations-${localDateStr(new Date())}.csv`
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}
