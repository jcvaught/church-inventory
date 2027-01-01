# COH-020 — Inventory hub: fix everything, then import FXCC's sheet

Status: **Batches A, B, C and D shipped 2026-12-31 (D's Gemini review owed); E not built.** Plan reviewed by Codex and Gemini 2026-12-31. Owner: Claude · Reviewers: Codex, Gemini. Findings behind it: `docs/backlog.md`,
"Pre-import review, 2026-12-31".

**Owner decided 2026-12-31:** all of it is fixed before the import, partial borrowing included. Sheet rooms become:
Security Room → **Security Office** (exists), FACP → **FACP** (new), Office RR → **Office Resource Room**, which is
the existing "Office Storage Room" under its new name (no FXCC item uses the old name as of 2026-12-31). Room 118 → **Room 118** (new).

**Live data, measured 2026-12-31, all 12 churches:** 13 items (all Available), 43 supplies (all with a number for count and
minimum), 0 reservations, 0 bundles. Nothing needs converting.

## 1. How the data will look

**Item**
- `quantity`: whole number, 1 or more. Missing means 1.
- `spot`: text, e.g. "Metal Cabinet Two". Finer detail ("2nd Drawer") stays in `notes`.
- `loans`: map of loan id → `{ person, qty, date, returnDate, purpose, ministry, reservationId, by }`.
- `repairQty`: units out for repair. Missing means 0. One shared repair note per item, as today.
- **Free units = quantity − loaned − repairQty.** One pure helper, `itemStock(item)`, computes it; no screen does its own sums.
- Existing fields stay filled in as a summary, so the digest, email and any missed reader stay sensible: `status` = Checked Out if any loan
  exists, else Under Repair if no unit is free, else Available (Disposed unchanged); `assignedTo` = "Alice (10), Bob (5)";
  `expectedReturn` = the earliest due date; the other checkout fields come from the earliest loan.
- **`loans` present = the truth; the summary fields are then never read for stock.** Without `loans`, a Checked Out item reads as one loan of
  its whole quantity, and an Under Repair item as all units in repair. The next stock change writes the new fields.

Loans sit on the item, not in a subcollection: a browser transaction cannot query a collection, and one document means two people cannot
take the same units.

**Supply**
- `quantity: null` = not counted. `minQuantity: null` = no low-stock alert. A new supply still starts at minimum 5; clearing the box now
  means "no alert" instead of silently becoming 5.
- `spot` as above; `notes` becomes editable.

**Old open tabs.** The app only offers a reload when a new version ships, so an old tab can keep running. It cannot damage `loans`, because it
does not know the field. On an item that has loans, its own checkout or return would be ignored by the new screens. The window is short
(a tab opened before Batch C), the reload banner covers it, and the import comes after. So **no security-rules change and no data conversion**.
(A revision-number rule was drafted and cut on Gemini's advice.)

**Stock changes.** All run in one transaction on the current record, and refuse if free units would go below 0.

| Action | Loans | repairQty | quantity | Refused when |
|---|---|---|---|---|
| Check out N | add a loan of N | | | N > free |
| Return N of a loan, D of them damaged | that loan − N | + D | | N > that loan, D > N |
| Send N to repair | | + N | | N > free |
| N repaired | | − N | | N > repairQty |
| Retire N of several, from the free ones | | | − N | N > free, or N = all |
| Retire N of several, from those in repair | | − N | − N | N > repairQty, or N = all |
| Retire the whole record | | 0, old value kept for undo | unchanged | anything on loan |
| Undo a retire | | restored (+ N if they came from repair) | + N if part was retired | |
| Set quantity to Q | | | Q | Q < loaned + repairQty |
| Move or delete | | | | anything on loan or in repair |

## 2. Batches

Each batch ships on its own: unit tests, emulator run of the real screens at laptop and phone width as admin, manager and member, lint, build,
Codex and Gemini on the diff, push, then a check that it is live.

### Batch A — finding things, and the small bugs (web only)
1. `spot` on both forms, both lists, detail, print, label and CSVs. The box suggests spots already used in that
   location, so "Cabinet top" and "Cabinet Top" do not split again. No separate Spot filter; search covers it.
2. Search (both pages and global search) covers spot, notes and tags.
3. Items and supplies are sorted A–Z in the store, so every list and picker follows. Items gets a tag filter.
4. Supply notes in Add and Edit. Supplies CSV gains tags, notes, spot; the item print gains notes and spot. The location report shows spot.
5. Return and Repair forms reset each time they open. Edit Item requires a description.
6. A reservation that fails to save says so and keeps the form (`addReservation` must return whether it saved; it feeds three callers,
   including the recurring loop, which reports how many saved).
7. One shared `generateId`: skips words under 2 usable characters, and takes both items and supplies into account.
8. **Renaming a location updates its records:** add the new name, update items and supplies in batches, then remove the old name, so an
   interrupted rename can be run again. Removing a location still in use is refused with the count. Tags get the same treatment, and renaming a
   Space updates `roomName` on items and supplies. A half-finished audit saved on the device follows the new name.
   Settings list edits read the current list in a transaction instead of overwriting it.
9. Bulk move takes an optional spot and otherwise clears it, since the old shelf no longer applies.
10. Exported cells that start with `=`, `+`, `-` or `@` are written as text.

### Batch B — supplies without a count (web + functions)
1. One `isLowStock(supply)`: true only when count and minimum are both numbers and count ≤ minimum. Replaces the copies in `App.jsx`,
   `SuppliesPage.jsx` (filter, banner, card, bar, detail), `InsightsPage.jsx`, `src/lib/attention.js`, `functions/lib/attention.js`.
2. Not-counted supplies show "Not counted", never OUT or LOW. Use and Restock are replaced by **Set count** (with an optional alert
   level). A real count of 0 still shows OUT, with or without an alert level. Every `minQuantity ?? 5` goes: it would turn "no alert" back into 5.
   Supply burn rate shows "—" for days left.
3. Anyone who can log use or restock may set a first count. Correcting an existing count stays admin-only (DEC-2026-026).
4. Dashboard low-stock list shows the first 10 and links to the rest.
5. Deploy the functions that use the digest after the web push; check their invoker permission afterwards.
6. Found while building Batch A, web only: renaming a ministry updates the items and supplies that use it, and one still in use cannot be
   removed. List every other record that stores a ministry name first (jobs, reservations, tasks) and carry those too, or say on screen
   which ones keep the old name.

### Batch C — quantities and partial borrowing (web + functions)
1. `itemTransitions.js` works in units: check out N, return a loan or part of it, send N to repair, mark N repaired, retire N, change the
   quantity, move. Refusals say why: "Only 12 of 44 are free."
   - Return asks how many came back and how many are damaged. Only the damaged ones go to repair, and the item's overall condition
     changes only for a single item or when every unit is back.
   - Retiring part lowers the quantity and logs it; retiring all is today's Retire, and is refused while units are on loan.
     (Today retiring a borrowed item silently clears the loan.)
   - Quantity cannot go below what is loaned or in repair, and changes inside the transaction, not in the plain edit.
   - A single item behaves exactly as today, with no quantity box.
2. Screens use `itemStock`, never `status`, to decide what is allowed: Check Out and Send to Repair show while a unit is free, Mark Repaired
   while `repairQty` > 0. Rows show "24 of 44 available"; the detail window lists each loan with its own Return button, and Return on
   a row asks which loan. The status filters overlap on purpose: an item can be both Available and Checked Out.
   Bulk checkout takes 1 of a single item and asks for a number on others. Bulk return skips items with several borrowers and says so.
3. Dashboard shows one line per loan, so "My checkouts" and overdue are right for each borrower.
4. History rows carry quantity and loan id. Insights pairs a return with its checkout by loan id, else as today.
5. Purchase price and value are for the whole record; the form says so when quantity is above 1. Insurance CSV, item CSV, print, location
   report and audits show quantity, and audits show how many should be on the shelf. A half-finished audit can be resumed (found in Batch A:
   the marks are saved on the device, but Begin clears them). Overdue is per loan in both `attention.js` copies.
6. Moving between Items and Supplies keeps the count, spot and notes, and managers may do it. The move writes a new record and deletes the
   old one; managers can already delete under the rules, and this adds no Delete button for them.
7. A loan's due date can be changed without returning it.
8. Deploy the digest functions again for the per-loan overdue change, with the same invoker check as Batch B.

### Batch D — reservations and bundles (web only)
1. Equipment reservations take a quantity, shown wherever a reservation appears (lists, detail, emails, CSV, Dashboard). A date is full when, on any day in the range, reserved (Pending, Approved) plus loaned units
   exceed the quantity. A loan counts until its due date. One that is overdue or has no due date counts for every
   later day, and the message names who has the units, so returning or dating that loan clears it.
   A loan made from a reservation is counted once. One pure function is used by the main form, recurring bookings, the room-hold form and Approve.
2. Checking out from a reservation writes the loan and the reservation's status in one transaction. Returning the last of that loan marks the
   reservation Returned in the same transaction. Taking fewer than reserved is allowed;
   the rest is released. This fixes the double booking and the never-closing reservation together.
3. Approve re-reads that item's reservations from the server first, and weighs the request against approved ones and loans only
   (built that way so two competing requests do not block each other). Two approvals in the same second can still both succeed; checkout is
   the hard stop, because it counts units in a transaction.
4. Found while building Batch A: "Repeat" with no end date, or one not after the event date, is refused with a message instead of booking
   one date. "Setup task created." shows only when the task saved. Renaming a Space updates the name on its reservations.
5. Bundles store a quantity per item (missing = 1) and show "14 of 20 free". If too few are free, the person can take what is there. Retrying
   after a partial failure skips what already went out, or it would be checked out twice.

### Batch E — the import (production data: needs the owner's go-ahead)
1. **Preview first.** A script reads the sheet and produces a page for John and Reuben: every row, Item or Supply, room, spot, count,
   spelling changes, and the open questions. Rule: bring it back = Item, use it up = Supply. Nothing is written.
2. Rooms map as above; "Office Storage Room" was renamed "Office Resource Room" in Settings on 2026-12-31 (no records used it), so do not add a second room. "Cabinet top"/"Cabinet Top" and "Wooden Shelf one"/"One" are merged. "Cleaning & Janatorial" is merged into the
   correct spelling. Categories become tags; existing tags are reused when they match (`plumbing`, `electrical`, `office-supplies`).
   Reuben's Details go to notes.
3. Blank count: Supply = not counted, with no alert. Item = the preview asks for a number (Claude suggested
   2026-12-31 filling in 1 and listing those rows to check; John has not decided). Imported supplies get no minimum, because the sheet has none.
4. Fixed document id per row, taken from the approved preview file, and create-only writes (Admin SDK `create`): running it twice adds nothing,
   and an id already holding something else stops the run.
   Each record gets `importId`. One activity row for the whole import, so the last-100 log is not flooded.
5. **Undo** deletes only records whose data still matches what was imported and lists the rest.
6. Run on the emulator, then production with John's yes. Check counts by room against the sheet, and open 10 random records.
7. Reuben becomes a manager (John, in Settings) and the sheet is marked "moved to ChurchOpsHub".

## 3. Not included
Form labels (COH-018 Batch 3), members' authority over stock (COH-005), a separate record per serial number inside one quantity, an
import screen for other churches, and a fully atomic reservation approval (would need a Cloud Function).

## 4. Choices made here that John can change
- Managers can move records between Items and Supplies.
- Not-counted supplies cannot be "used" until someone sets a count.
- Rows that are tracked one by one (iPads, video cameras, walkie talkies) import as one record with a quantity unless the preview says otherwise.
