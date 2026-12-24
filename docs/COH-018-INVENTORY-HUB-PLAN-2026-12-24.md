# COH-018 — Inventory hub review: fixes and plan

Source: three independent reviews (Claude, Codex, Gemini) of Items + Supplies on
2026-12-24, with most findings reproduced in the emulator. Owner: Claude ·
Reviewers: Codex, Gemini.

## Batch 0 — honest saves (built 2026-12-24)

- Every item/supply store write returns whether it saved. Pages keep the form
  open and never say "saved" on failure. Reservation checkout and bundle
  checkout read the result too.
- Move between Items and Supplies is one transaction (it could delete the record
  after a blocked create). Item → Supply now carries the Space link.
- Messages show above open dialogs, and errors are red (`FlashToast.jsx`).
- **Owner decision 2026-12-24:** an item returned "Damaged" goes to Under Repair.
  Mark Repaired then sets condition back to Good.

## Batch 1 — wrong results (built 2026-12-24; web only, no rules change)

1. **Double checkout.** Make check out, return, send to repair, mark repaired and
   retire transactions that check the current status first. The second person is
   told "Alice already has this" and nothing is overwritten. Retire clears the
   checkout fields; Undo restores what was there (`retireItem` returns the prior
   fields, not the open window's copy). Save the checkout purpose on the item, and
   clear it on return, so Batch 2 can show it. Moves read the current record inside
   their transaction and refuse an item that is checked out.
2. **Photos.** Removing a photo in Edit removes it. `resizeImageForUpload` rejects
   on an unreadable image instead of hanging on "Saving…".
3. **Bulk actions** act on every selected active item, including ones the search is
   hiding. The bar says how many are hidden. Switching to the retired list clears
   the selection, and records deleted by someone else drop out of it.
4. **History.** `updateItem` stops sending an undefined description, which makes
   Firestore reject the log row (bulk move, undo retire). New rows also carry the
   record's document id, so history survives an ID rename. Opening an item or
   supply queries its own rows by document id and by item id (equality only,
   sorted in the browser, no new index), so it no longer depends on the latest 100
   church-wide rows.
5. **Minimum stock of 0** is kept. Find every `|| 5` reader first, including
   digests and Insights.
6. **Supply use** is refused inside the transaction when stock is short, so the log
   cannot overstate use.
7. **Managers** edit, duplicate and retire every item and supply (owner decision,
   DEC-2026-026, replacing the earlier "pick a managed ministry" idea).
8. **Reservations and Coordination** use `FlashToast`. A reservation checkout does not
   claim success when the reservation update fails, and a bundle with failures shows
   an error and stays open.

## Batch 2 — screens (built 2026-12-24; web only, no rules change)

1. Search matches location, Space and tags.
2. Retired items: Restore button (whoever may retire), show reason/date/notes, and
   ignore the status filter in that list.
3. Item detail reads the live record, so it updates while open. Show repair vendor
   and expected date, estimated value, and the latest checkout purpose.
4. A saved filter whose option no longer exists resets to All. Add "In Use" to the
   status filter.
5. Linking a Space leaves Location alone unless the name is a real location.
6. Supply cards: details on top, buttons on their own wrapping row, Delete moves to
   the detail window, larger touch targets. Disable Use at 0 stock.
7. One Duplicate button. Readable Delete button. Escape closes only the top dialog.
8. Supply history labels edits and shows the new total after a restock.
9. A scan or link to a missing item says so, also when the church has no items.
10. Warranty dates compare as local dates.
11. Item rows open by keyboard. Search, filters and photo inputs get labels.
12. A refused save shows a plain sentence, not Firebase's raw error text.
13. Update Help to match what ships.

## Batch 3 — form labels, app-wide (its own commit)

`FF.jsx` compares a cloned child with the original, so no label is ever connected
to its field, in every hub. Small fix, wide reach: spot-check one form per hub and
run the accessibility E2E suite before pushing. Connect labels only to
`input`/`select`/`textarea`: Tags and Photo wrap a `<div>` and must use the group
label instead.

## Still untested

Camera scanning, label printing (Safari may block the popup because it opens after
an `await`), and AI photo identification with full-size phone photos (sent without
resizing). Not covered by Batch 2's sandbox run: each still needs a real phone.

## Verification per batch

Emulator run of each changed flow as admin, manager and member, at laptop and phone
width; `npm run lint`, `npm run build`, unit tests; Codex and Gemini on the diff;
then confirm the change is live.

## Out of scope

The Accountability hub's chain of custody still filters the latest 100 activity rows;
it can adopt `useRecordHistory` later.

D-3 (members may only add/subtract stock) needs a rules change and stays with
COH-005. Saves made while offline still wait for the connection.
