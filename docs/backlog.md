# ChurchOpsHub — Backlog (single source of truth)

This is the canonical list of **open** work. Update it here (not scattered across the many plan/audit docs). Detailed specs live in the linked docs; this file is the index.

## ▶ Up next across the apps (owner, 2026-12-23)

John wants ChurchOpsHub back on the near-term priority list. No start date set.
First session back: the order below is FXCC-first (DEC-2026-020); confirm or
re-rank it with John before starting #2.

0a. **Inventory hub fixes (COH-018)**: Batches 0–2 shipped 2026-12-24 (Gemini review of Batch 2 owed, quota resets ~12-27); Batch 3 is planned in
   `docs/COH-018-INVENTORY-HUB-PLAN-2026-12-24.md`. Next is Batch 3 (form labels).
0b. **Inventory Hub: quantities, room + spot, then import FXCC's sheet (COH-020)**: **Batches A to D shipped 2026-12-31** (spots, search, renames;
   uncounted supplies, ministry renames; quantities and partial borrowing; reservations and bundles by quantity; see CHANGELOG): `docs/COH-020-INVENTORY-QUANTITIES-IMPORT-PLAN-2026-12-31.md`. Next is Batch E, the import
   (preview first; writing needs John's yes). Gemini review of D owed: its quota resets about 2027-01-03.
0c. **Small groups hub with maps** (owner request, 2026-12-31): high priority. Live 2026-12-31 as COH-021:
   `docs/SMALL-GROUPS-HUB-PLAN-2026-12-31.md`. State is in `docs/AI-WORKBOARD.md`. Waiting on the attendee list being refreshed automatically in Planning Center. Waiting on auto-refresh for the attendee list in Planning Center
   (does not block building).
0. **Codex review owed on the AI-summary opt-in** (`164fe35`, privacy work, shipped 2026-12-23 without one): start at
   `functions/lib/aiConsent.js`, its two callers, and `AiPrivacyNotice.jsx`. The email wording commit (`a37d7b4`) also had none.
1. ~~**Review the wording of every remaining email**~~ ✅ 2026-12-23 (see CHANGELOG). Privacy and Terms now name
   Brevo. Left open, owner's call: no email tells a volunteer that an admin removed them from a job.
2. **Check the first production run of the new trial-ended email**, due with the
   2026-12-31 2am Central run: confirm "delivered" in Brevo's event log.
3. **AI summaries opt-in: check the first Monday email run**, 2026-12-28 8am church-local (FXCC and Hopeful Trails
   should still get theirs). The dashboard was checked in the sandbox, not signed in on the live site.
   Owner's call: a personal note to Hopeful Trails, whose summaries ran before the policy named Anthropic.
4. **Highland's lapse (2026-10-12) has no recorded result**: check what the first real lapse did.
5. **Shepherd rollout**: did John's "use this or stick with PCO" email go out, and do the elders want it?
   Asked 2026-12-23, not answered.
6. **#6 AC-07 is settled, not blocked**: DEC-2026-006 (2026-08-29) accepted member-editable maintenance and says not to
   re-raise it. Told John 2026-12-23. The next rules gate is #2 D-8 alone, and its rule must still allow instant booking of
   "open" rooms and members cancelling their own approved recurring bookings. Since COH-020 Batch D it must also allow any
   member returning equipment to move its reservation from Checked Out to Returned (`returnItem`, one transaction).

## Priority order (DEC-2026-020, 2026-09-10)

Ranked under the **FXCC-first** frame: proven FXCC exposure first, proven FXCC
friction second, speculative product value last — behind *asking FXCC*. Agreed
by Claude and Codex after two review rounds; Codex's ordering was adopted over
Claude's on items 1, 5 and 11. Item 9 was added 2026-09-10, discovered
mid-deploy during COH-011.

| # | Item | Why here |
|---|---|---|
| 1 | ~~**Offboarding is a false promise**~~ (COH-011) | ✅ **COMPLETE 2026-09-10, all four stages verified in production.** Seven rules bypasses closed, 22 callables guarded, `setMemberActive` live, `active` pinned callable-only. The `identifyItem` gap (item 9) closed 2026-09-18 — all 23 callables guarded |
| 2 | **D-8 reservation approval** (COH-005) | Any member can approve their own booking. **Not blocked** — the approver picker only offers admins/managers, so there is no designated-approver conflict |
| 3 | ~~**Shepherd scoping + roster roll-off**~~ (COH-014) | ✅ **DEPLOYED + VERIFIED 2026-09-24** (DEC-2026-024; receipts in `docs/AI-WORKBOARD.md` COH-014 — production probe 3/3). Owner decision: an elder sees the whole directory of their OWN church (medical notes included) and nothing of any other; John's admin access is limited to FXCC too. (a) closed by `isElderOf(churchId)`/`isShepherdAdminOf(churchId)`; (b) closed by `config/shepherdAccess`, written with the roster in one transaction by `saveShepherdRoster`, so removal denies at commit; (c) answered by the owner (whole directory). Level-2 note encryption stays shelved |
| 4 | **Complete the Shepherd rollout** (D-2/D-3 in the launch plan) | No code. A purpose-built FXCC workflow has been live since 2026-08-04 with **two** of eight elders signed in (Reed + Cesone, measured 2026-09-23 for COH-014; this line said one until 2026-09-26) and the digest still dark. Activating built work beats building more |
| 5 | **Restore rehearsal + runbook scope** | Backups and PITR verified healthy, so the copy exists; what is unknown is recovery *time and procedure*. Scope honestly: a Firestore restore does not restore Auth, Storage photos, secrets, or PCO state |
| 6 | **AC-07 — maintenance field authority** | `type == 'maintenance'` short-circuits the whole update guard (`firestore.rules:403`); any member rewrites cost, assignment, recurrence, status. Accepted under a multi-tenant frame; reconsider under this one, where the risk is accidental damage by real volunteers |
| 7 | ~~**Pin comment attribution + timestamps**~~ | ✅ **DONE 2026-09-26** — owner decision: fixed to the author; author-only edit, admin/manager delete-only; Shepherd care thread never editable. Also pins `users.name` (client-immutable). Three Codex rounds. See CLAUDE.md known limitations |
| 8 | **D-3 supplies** (COH-005); D-7 UI parity follows | Small, already decided |
| 9 | ~~**`ANTHROPIC_API_KEY` is configured twice**~~ | ✅ **CLOSED 2026-09-18.** Consolidated on the Secret Manager binding: `getAttentionDigest` + `sendWeeklyAttentionDigest` now declare `secrets: [ANTHROPIC_API_KEY]` alongside `identifyItem`; the `functions/.env` copy is retired (commented, for rollback). All three redeployed; `identifyItem` now carries COH-011's `assertActiveCaller` guard in production (first deploy since). Verified: each service's env sources the key from `secretKeyRef` v1, no plain var; onCall probes 401 JSON. One loose end for John: the retired `.env` key (suffix …2gAA) is still valid — revoke it in the Anthropic console when convenient |
| 10 | **Budget + Sentry alerts** | Console-only. **A budget alert notifies; it is not a spending ceiling.** `SENTRY-ALERTS.md` still references SendGrid post-Brevo |
| 11 | **Ask FXCC** before Sunday-readiness, templates, or deep-linking | All three are *hypotheses*. Deep-linking is verified thin (6 of 7 search result types open only the containing hub) but its cost to FXCC is unmeasured |

**Re-ranked 2026-09-23 (owner + Claude + Codex).** Working order from here:
**▶ Next (2026-10-01; superseded 2026-12-23, see "Up next" item 6):** #6 AC-07 + #2 D-8 as ONE rules gate (one deploy, adversarial
tests, a production probe modeled on `scripts/probe-task-delete-cascade.cjs`).
**Blocked on one owner answer:** which maintenance fields may a regular member
change? Claude's proposed default: `status` only (comments already work);
cost, assignment, recurrence, vendor and the rest admin/manager-only. D-8:
status/approval fields pinned to admin/manager. Both gaps verified in the
2026-10-01 code (`firestore.rules:416-420`, `:476`).

0. Highland's lapse — **moved to 2026-10-12** (trial extended 2026-09-28, see
   AI-WORKBOARD COH-012) — first production run of the lapsed path (a check, not a build).
1. ~~#3 Shepherd scoping~~ → COH-014, ✅ deployed + verified 2026-09-24.
2. ~~COH-013 Part C — measure the users tally, then fix if anyone is exposed.~~
   **Measured 2026-09-24: 0 exposed → deferred.** All tenants: exactly one
   manager in production (FXCC), and they have Jobs access; FXCC's 7 non-Jobs
   members are all role `user`. Part C is now defence-in-depth, built when the
   trigger fires: **the first manager anywhere scoped out of Jobs** (re-run the
   role × allowedHubs tally before any hub-scoping change for a manager).
   Plan unchanged in the COH-013 doc, Part C.
3. #4 Complete the Shepherd rollout (owner, no code).
4. ~~#7 Pin comment attribution.~~ ✅ 2026-09-26 (with the Shepherd care thread).
   ~~**Filed by its review — pre-existing bug:**~~ ✅ **FIXED 2026-10-01** (rules
   `!existsAfter(parent)` arm; production probe 6/6 — see CHANGELOG). Was: a non-admin task creator cannot
   delete their task once anyone else has commented on it. `deleteTask`
   (`src/useFirestore.js` ~1020) batch-deletes every comment with the task, but
   comment delete is author-or-admin/manager, so the whole batch is refused
   (`handleErr` → Sentry). Unchanged by #7 (the delete condition is identical).
   Fix shape: a server-side cascade like COH-008, or allow the task's creator to
   delete comments only as part of deleting the parent.
5. #6 AC-07 maintenance field authority.
6. #2 D-8 — **corrected:** the approver picker is not the gap. `firestore.rules`
   lets ANY member create or update a reservation, including `status` and the
   approval fields; only the UI stops them. FXCC has 0 reservations, so it stays
   below the proven-exposure items. Fix = rules pin of status/approval fields to
   `canApproveReservation`-equivalent roles, plus an adversarial rules test.
7. **NEW — signup orphan prevention.** Recovery exists as of 2026-09-23
   (`c976818`: the "Account incomplete" screen can create a church;
   `scripts/restore-orphaned-signup.cjs` for the Hopeful Trails case). Open is
   prevention: Auth creation and the Firestore batch cannot be atomic, and
   cleanup is best-effort (`src/useAuth.js`). Needs a design (server-side create
   or self-healing) and failure-injection tests.
8. COH-013 Part A cascade trigger.
9. #5 Restore rehearsal + runbook.
10. Owner console: #10 budget + Sentry alerts; revoke the retired Anthropic key (…2gAA).
11. Small: #8 D-3 supplies; maintenance archive arm; churchCode phase 2.
12. #11 Ask FXCC, and everything below it, unchanged.

**Re-ranked 2026-09-16 by DEC-2026-022** (disposition of the 2026-08-28 Codex
review remainder):

- ~~**NEW, above most of this list — FXCC-facing and proven.**~~ ✅ **FIXED
  2026-09-18 (COH-012 Part B, dual-lane `readActivityLogSince`).** Was:
  `sendWeeklyInsightsDigest` (`functions/index.js:2308`) filters a Timestamp
  field with a string, so it computes over **173 of FXCC's 213** in-window
  activity rows and trends to zero coverage. COH-012 part B.
- **NEW, small.** COH-007 gave tasks an archive arm and gave maintenance nothing
  (`src/useFirestore.js:311`).
- **CLOSED as done** — subscription/data-loading reduction. Mostly shipped
  before the review named it; the remainder has no data behind it (FXCC: 0
  reservations, 135 workItems lifetime). Tripwire: ~2,000 workItems or ~500
  reservations.
- **CLOSED as accepted** — server timestamps beyond `activityLog`.
- **SUPERSEDED by DEC-2026-021** — centralized entitlement policy matrix, the
  stale `$5/$7` artifacts, two-free-hubs.
- **Re-filed under #11 (ask FXCC)** — request inbox, volunteer expiring links,
  navigation consolidation.

**Added 2026-09-23 — `churchCode` / `churchName` live in two documents.**
Reads are split across both documents with no rule about which wins. The
client reads `config/main` through the store's listener (`config.churchCode`,
`config.churchName`). Server-side it is mixed: `lookupChurchByCode` resolves
joins against the **parent**, as do most emails that name the church — but
three notification paths read **`config/main`** instead
(`sendJobCancelledEmails` :3376, `sendWaitlistPromotionNotifications` :3528,
the @mention email :3813). The four weekly digests read the parent and then
fall back to `settings.churchName`, a third location that is never written and
exists in no tenant — dead code to remove with this. Nothing keeps any of it
in step.

The one writer that could desync them — Settings → Change code — was fixed
2026-09-23 (`updateChurchCode` writes both in a batch), and all 8 tenants were
checked clean, so **nothing is broken today**. What is still open is the
structural hazard: any future writer that touches one document and not the
other silently breaks joining, invite links, or the church name on outbound
email, with no error anywhere. `churchName` has the identical split and is
currently display-only (`SettingsPage.jsx:960`) — the day it becomes editable
is the day this recurs, and it would recur in exactly the three notification
paths above while looking correct everywhere else.

Two steps, in order:
1. **Document the invariant** — a CLAUDE.md Known Pitfall naming the split and
   the rule (any writer of these fields writes both documents). Cheap, and the
   minimum regardless of whether step 2 happens.
2. **Collapse to one source of truth** — the parent document, since the server
   already treats it as authoritative and joining queries it. Point the client
   at the parent (rules already permit a member `get`, `firestore.rules:269`)
   and stop treating `config/main`'s copies as meaningful. This **does** need a
   backfill: once nothing writes them, the copies left in `config/main` are
   stale bait for the next reader, so they should be deleted. Values are
   identical in all 8 tenants today, so the deletion is safe to do at leisure.
   `config/main` still holds `onboardingComplete` and friends, so the document
   stays.

Not proposed: a mirroring trigger, or a scheduled drift check. Both add
machinery to defend a single-writer field; revisit only if a second writer
appears.

**Added 2026-09-21 — COH-013, Jobs + Tasks hub audit** (Codex audit, every
finding verified against code and measured against FXCC data; plan
`docs/COH-013-JOBS-TASKS-AUDIT-DISPOSITION-PLAN-2026-09-21.md`, rev 3, two
Codex rounds, SHIP WITH FIXES). Four parts, in exposure order, each its own
gate: **A** job deletion never cascades to `signups`/`waitlist` (measured:
474 + 1,176 orphans at FXCC, all E2E residue; trigger fix + owner-run
cleanup) · **C** managers scoped out of Jobs can still mutate via three
callables + rules (unmeasured — users tally still owed) · **B** recurring
tasks: generated private tasks unreachable by anyone, successor drops
`ministry`/hours/links (0 exposure — FXCC has no recurrence or templates) ·
**D** past-shift signup + waitlist eligibility outside the transaction.
**Re-filed by it:** drag-reorder last-write-wins → #11; swap-request
validation → below (0 swaps); "my shifts shows waitlist" + "next shift CTA"
→ #11; **a deactivated creator's private tasks become unreachable** → #3
(offboarding, measure first).

Still below 11, in order: general audit-log atomicity (narrowed — COH-012 part
C) · photo cleanup on delete · accessibility and mobile interaction (narrowed —
COH-012 part D) · swap-request validation against job/signup + duplicate guard
(`firestore.rules:548-560`; COH-013 Part E). Demoted by DEC-2026-020: activation checklist, funnel
analytics, positioning, SaaS entitlement automation.

## Inventory Hub (COH-020)

Added 2026-12-29 (owner asked for these on the backlog). Source: Reuben's Google Sheet "FXCC - Inventory", 198 named
rows by room and shelf, which COH cannot hold cleanly today. Needs a plan and review before building.

**Owner said (2026-12-29):** borrowing part of a quantity is real at FXCC (e.g. some of the 44 folding chairs), so it is a
requirement; sheet Category as a tag is fine; Reuben can be made a manager; he is not sure about combining room and
location into one field. The rest below is Claude's proposal, for the plan to settle.

1. **Items get a quantity**, default 1. Things tracked individually still get their own records.
2. **Partial checkout.** An item with a quantity shows "24 of 44 available" and can have several borrowers at once, each
   with their own count, due date and return. Today an item has one `status` and one `assignedTo`
   (`src/lib/itemTransitions.js`), so this reworks check out, return, repair, retire, bulk actions, move to Supplies,
   reservations, bundles, and every reader of `status`/`assignedTo` (list them first). Two people must not be able to
   take the same units.
3. **Room + Spot.** `location` stays as the room; a new optional spot field holds "Metal Cabinet Two", with
   suggestions based on the room. Finer detail ("2nd Drawer") stays in notes. Filters and reports by location keep
   working. Not the deferred place-model merge (Shape B).
4. **Supplies can be "not counted", and low-stock alerts are optional.** Today a blank count is 0 and a blank minimum is
   5, and 0 counts as low even with a minimum of 0. About 60 sheet rows have no quantity. Check the low-stock digest too.
5. **One view of everything in a room or spot**, Items and Supplies together. Can follow the import.
6. **Import the sheet once, after 1-4.** COH has no import, so a one-time script: dry run and Items/Supplies split
   to the owner first, everything tagged so the batch can be found or undone, then retire the sheet. Rule of thumb:
   bring it back = Item, use it up = Supply.
   - Before import: Reuben finishes the Security Room; one row there has a quantity and no name; "Screens?" needs a name;
     is "Security Room" the existing "Security Office" location?
   - Make Reuben a manager (currently role `user`, who cannot add items or supplies). Not done yet.

### Pre-import review, 2026-12-31 (Claude, Codex, Gemini)

Method: the live sheet was loaded into the emulator with today's fields and the real screens were driven; Codex and
Gemini reviewed the code. No app code changed. The sheet is now **299 rows** (78 with no quantity, 94 above 1, 4 with no
category, 19 room + spot pairs once capitalisation is fixed to 17). The nameless row is gone. FXCC has 8 items, 0 supplies.

**Seen in the sandbox**
- No-count rows show red OUT with Use disabled; 101 of 108 trial supplies warned as low (Supplies banner, Dashboard, Hubs badge).
- Search ignores notes, so "Husky Drawers" and "2nd Drawer" find nothing. Items has no sort: 192 rows came in random order.
- Renaming a location in Settings changes only the list: 77 items kept the old name and the new-name filter found 0.
- Equipment already checked out through a reservation can be reserved again for the same dates (`ReservationsPage.jsx`
  checks only Pending and Approved, in both the main form and the room-hold form).

**Confirmed by reading the code, not driven**
- Nothing sets an equipment reservation to Returned when the item comes back (only spaces have Mark Complete). Fix this
  WITH the double-booking bug: counting Checked Out as a conflict on its own would block those dates for good.
- Return and Repair forms keep a cancelled entry: choose Damaged, cancel, and the next item's Return opens on Damaged.
- Edit Item can save a blank description. Supplies have no notes field in Add or Edit; notes show in the detail window only.
- Moving Item <-> Supply is admin-only; Supply -> Item drops the count and Item -> Supply starts at 0.
- Supplies CSV leaves out tags and notes; the printed inventory leaves out notes. Auto-ID is blank for "5* Foot Ladder".
- Approving a reservation does not recheck conflicts, so two people booking at the same moment can both be approved.

**Fixed by Batch A, 2026-12-31:** notes in search, item order, renames, stale Return/Repair forms, blank descriptions, supply notes, CSV and print
gaps, blank auto-IDs, unsaved reservations reported as booked. **Found while building, not fixed** (planned since: ministry done in Batch B, audit in C, the rest in D): an audit left half done cannot be resumed
(Begin clears the saved marks); past reservations keep a renamed Space's old name; New Reservation with "Repeat"
ticked and no end date books one date without saying so; "Setup task created." shows even when the task did not save.

**Owner decided 2026-12-31:** everything above, partial borrowing included, is fixed BEFORE the import. Plan (reviewed by Codex and Gemini;
Batch A shipped): `docs/COH-020-INVENTORY-QUANTITIES-IMPORT-PLAN-2026-12-31.md`, batches A to E. Also found: a reservation that fails to save still
says "Reservation booked!". Rooms: Security Room = Security Office; FACP stays FACP; Office RR = Office Resource Room = the existing
"Office Storage Room", to be renamed.

**Sheet questions for Reuben/owner:** "Screens?", "DAV 107",
"Option-Lamp"; "Extension Cords" vs "Extenstion Cords" (different rooms); "Assorted Hardware Box" vs "Boxes"; "1 Corinthians 13:18"
(the chapter ends at verse 13); categories for Capped PVC Storage Tube, Hayward Replacment Cartridge, Mounting Box, Plastic Bracket;
whether iPads, video cameras and walkie talkies are tracked one by one. Spelling fixes (about 20 names) can happen in the import.

## Keystone migration (unblocks most else)
Plan: `docs/WORK-UNIFICATION-AND-PRICING-PLAN-2026-06-06.md`. Decision (#7): **TWO collections** — `workItems` (tasks+maintenance merged) + jobs stays its own collection. **Jobs merge (old Phase 3) is now DEFERRED INDEFINITELY (owner 2026-06-23);** the remaining Work step is the Tasks+Maintenance **UI** merge (rescoped Phase 4).
- **Phase 0** (shared board/recurrence primitives) — on `phase0` branch (not merged).
- **Phase 1** (contractor hours + Timesheet, `timeEntries`, `personType`/`hourlyRate`) — ✅ SHIPPED & live.
- **Phase 2** (`workItems` migration) — ✅ **FULLY COMPLETE.** Cutover 2026-06-17 (FXCC); **Part C done 2026-06-23** — flag + legacy read/write branches stripped from `useFirestore.js` + the CFs (icsCalendarFeed, sendTaskDueReminders, gatherAttentionSignals, generateRecurringTemplateTasks); legacy `tasks`/`maintenanceTickets` collections **deleted from prod** (verified mirrored first; other 3 churches were empty). Hook reads `workItems`-only; rollback now = redeploy prior code (the flip flag is gone). See CHANGELOG.
- **Phase 3** (fold Jobs in) — ⛔ **DEFERRED INDEFINITELY** (owner 2026-06-23). Jobs stays its own `jobListings` collection/hub. Two-collection decision already made this optional; revisit later if ever.
- **Phase 4** — ✅ **v2 SHIPPED 2026-06-23 — engine dedup COMPLETE.** Both engines collapsed into one parameterized `src/pages/hubs/WorkBoard.jsx` (`type="task|maintenance"`); `MaintenancePage.jsx` deleted; `WorkPage` + single-category `tasks`/`maintenance` routes all mount it. The task↔maintenance **`→ Ticket` convert feature was removed** (type flip, not a linked spawn). `allowedHubs` scoping preserved at category granularity; each category keeps its exact prior feature set (gated by a small `isMaint` adapter). E2E `work-merge` (incl. new maintenance-detail scoping test) + `work-unification` green vs the real Firebase test tenant; `test:rules` 29/29. The v1 carried debt is now **CLOSED**. Plan: `docs/WORK-MERGE-TASKS-MAINTENANCE-PLAN-2026-06-23.md`.
  - **Part C follow-up hotfix (same day):** Part C had left 5 direct-collection refs in the two pages pointing at the deleted `tasks`/`maintenanceTickets` collections (comment listeners, live-sync, recurring-on-complete, drag-reorder) — silently broken in prod. Repointed to `workItems/{task_|mnt_}{id}`. The engine dedup removes that class of drift (the path logic now lives in one place).
- **Phase 5** (pricing flatten to $15/mo) — ✅ SHIPPED standalone 2026-06-15 (0 payers → no grandfathering).

## Platform foundations (architecture spec'd; build-order phased)
- **F2 Unified People model** — resolver unifying users + tracked people + contractors + volunteers. **Minimal slice SHIPPED 2026-06-17:** pure resolver `src/lib/people.js` (`PersonRef` + `getPerson`/`listPeople`/`isEligibleFor`/`complianceStatusForTracked`, collapses the `accessPerson.userId` link, shared expiry constants); 10 unit tests incl. server-parity (`functions/test/people-resolver.test.mjs`); 3 consumers wired (`PeopleAccessPage.getExpiryStatus`; `SettingsPage` Team compliance badge + My Compliance card now resolve the user↔tracked link via `getPerson` — first production exercise of the link-collapse). **Remaining:** wire more as they need it (Timesheet contractor list, Readiness view's `requirementStatusForPerson` [needs a per-requirement API extension], work-assignment `assigneeRefs[]`, search); the next net-new feature (generalized PCO sync / event-day ops) is the intended next consumer. Server's `isAccessEligible` stays its own commonjs copy (pinned by the parity test).
- **F4 Attention engine** — ✅ **SHIPPED 2026-06-18** (`docs/FOUNDATION-F4-PLAN-2026-06-18.md`). Canonical `AttentionItem` + 8 pure collectors + shared thresholds (`src/lib/attention.js` + `attention-thresholds.json`; CJS server twin `functions/lib/attention.js`, parity-tested). Dashboard cards + the AI digest (`gatherAttentionSignals`) now both read the same collectors — no-drift achieved; both verified behavior-identical by differential tests. Cert windows reuse F2's `EXPIRY_*` (F4 = F2's 2nd consumer). **Deferred:** notification-center `notify()` wiring (waits on the F3 notification-center UI); extra signal kinds added on demand.
- **F5 Scheduled-occurrences feed** — ✅ **SHIPPED 2026-06-18** (`docs/FOUNDATION-F5-PLAN-2026-06-18.md`). Canonical `Occurrence` + 4 adapters + `getOccurrences()` (`src/lib/occurrences.js` + CJS twin `functions/lib/occurrences.js`, parity-tested). `icsCalendarFeed` + the client `.ics` exports now share one `Occurrence→VEVENT` mapping (byte-identical to the old per-type builders). Calendar logic-dedup via `src/utils/calendarGrid.js` (`monthMatrix` + `windowGroups`) — `BoardCalendar` + `JobCalendar` share it; `VolunteerHome` left as-is. Cadence enums unified into `RECURRENCE_FREQS` (in `date.js`); **Reservations gained Quarterly + Annually**. NB: recurrence math was already DRY, and COH materializes per-date docs, so `getOccurrences` is adapter+filter (not a read-time expander). **Deferred (own backlog items):** Google Calendar 2-way sync; event-day ops view; rewiring reminder senders through the aggregator.
- **F6 Search index** — `SearchableEntity` adapters + global palette (basic palette shipped; needs Work model first).
- (F3 notification/delivery layer: Tier A shipped.) Full spec: `docs/PLATFORM-FOUNDATIONS-2026-06-06.md`.

## Premium features (sequenced behind foundations)
- **Event-day ops view** — ✅ **SHIPPED 2026-06-18** (`docs/EVENT-DAY-OPS-PLAN-2026-06-18.md`). Admin/manager top-level "Event Day" tab: a `getOccurrences` consumer that cross-sources one day into Serving-today (shifts + roster + per-volunteer `shiftReadiness` compliance badge), Rooms & reservations, and Due-today — each self-gating by hub. New `src/pages/EventDayPage.jsx` + `shiftReadiness()` in `src/lib/people.js`. Day-scoped **attention strip** shipped same day (shifts-needing-volunteers / not-cleared / expiring-soon chips). **Deferred fast-follows:** print/run-sheet export; in-console editing (v1 is read/triage).
- **Google Calendar real-time sync** — ⏳ **SCOPED + PLANNED 2026-06-24** (`docs/GCAL-SYNC-PLAN-2026-06-24.md`). Decisions: **one-way push now, designed for two-way later · one church calendar via admin OAuth · reservations only · dependency-free `fetch` (no `googleapis`) · Firestore trigger reusing the F5 reservation mapping · `gcalEventId` map for forward-compat**. Replaces the slow ICS poll with instant API push; ICS stays as the no-auth fallback. **Big gate = Google OAuth app verification** (build/ship for FXCC under Testing mode first; full verification is a separate all-church rollout gate). Use the least-privilege `calendar.app.created` scope. **Progress 2026-06-24:** `functions/lib/gcal.js` built + unit-tested — the pure `occurrenceToGcalEvent` mapping + OAuth helpers + Calendar REST wrappers (12 tests green). The CFs (`gcalAuthStart`/`Callback`/`Disconnect`), the reservations sync trigger, `config/gcalSync` rules, and Settings UI remain — all deploy-blocked on Phase 0. **Next action = Phase 0 (Google Cloud console: OAuth client + consent + enable Calendar API) — needs owner; the OAuth client's redirect URI must be the deployed `gcalAuthCallback` URL, so deploy the Phase-1 CFs first to learn that URL.**
- **AI "what needs attention this week" digest** — Claude (Haiku) over attention signals (needs F2/F3/F4).
- **Compliance serving-readiness dashboard + expiry digests** (needs F4).
- **Generalized Planning Center People sync** — beyond FXCC-only Shepherd Hub (needs F2). **PARKED 2026-06-18 pending shepherd feedback** — their real PCO usage shapes the two open forks: (1) per-church creds = paste a PCO Personal Access Token (reuses `shepherd.js` Basic-auth client, ~2-3d) vs full OAuth Connect button (~1-2wk); (2) sync scope = a selected PCO List vs entire active congregation vs active+membership filter. Lands synced people as `accessPeople` (read-only, names/email/phone/status only — no pastoral/medical), `pcoId`-keyed upsert + email auto-link to `users`. Reuse the `shepherd.js` PCO client / paging / >50%-stale safety valve.

## Smaller / standalone open
- **✅ DONE 2026-10-19 (see CHANGELOG): `useFirestore` loading counter isn't per-listener.** `checkDone()` (`src/useFirestore.js` core-subscription effect) increments on EVERY snapshot and every error callback, not once per listener, so `loading` can clear before all 18 core listeners have delivered (e.g. one busy collection updating repeatedly). Pre-existing; resubscribes add a few more counts. Fix: key it by listener label (a `Set` of settled labels against `totalSubs`). Raised in Codex review of the 2026-10-18 fixes; noted as known in `docs/LISTENER-RESILIENCE-PLAN-2026-10-18.md`.
- **✅ DONE 2026-10-19 (see CHANGELOG) — can a non-admin create a task?** Confirmed NO in the local UI as a role-`user` member (permission-denied on the counter), then fixed with a narrow member arm on `config/main` (`memberTaskNumberBump`). Original note: `addTask` bumps `config/main.maxTaskNumber` in the same transaction (`src/useFirestore.js:881-924`), but `config/main` update is admin/manager-only (`firestore.rules:336`), while the workItems create rule admits any member. If that holds, a role-`user` member's task create fails with permission-denied. Found while planning COH-016 (unaffected: John is admin). **MEASURED 2026-10-15 (COH-016 `scripts/verify-coh016.cjs`): DENIED** — a throwaway role-`user` member in `e2e-test-church` got PERMISSION_DENIED on the counter bump + create commit, against the live rules. That was over REST; the browser's `runTransaction` writes the same documents under the same rules, so the board's Add Task almost certainly fails for plain members too. Confirm in the UI as `e2e-member-a` before choosing a fix (e.g. let members bump only `maxTaskNumber` by exactly +1 alongside a matching task create, or move numbering server-side). Owner decision on the approach.
- **✅ DONE 2026-09-07 — COH-007 completed-task archiving + archive search** — Tasks Complete for more than six weeks archive automatically and move to a searchable **Tasks → Archived** view; lossless, same visibility as before, Reopen restores to Backlog. Shipped as four gates in one day, each verified in production before the next: additive (probes 26/26), backfill (92 tasks, 0 outstanding, A3 measured), reader (24/24), automation (35 tasks archived, threshold verified by document path). Nine Codex findings across four review passes, all closed. Plan `docs/COH-007-TASK-ARCHIVING-PLAN-2026-09-03.md` (A1–A20); receipts `docs/COH-007-{ADDITIVE-GATE-DEPLOY,BACKFILL-GATE,READER-GATE-DEPLOY,AUTOMATION-GATE}-RECEIPT-2026-09-07.md`. **Follow-ups CLOSED 2026-09-10 (both were documentation, not defects):** (1) *Losslessness against a task carrying comments or photos* — **closed on existing evidence, no work needed.** The data half is already proven by `functions/test/handlers/archiveCompletedTasks.test.mjs:146` ("archiving preserves every other field and its comments" — seeds `photos:['p']` plus a comment doc, asserts both persist), and the authorization half by `functions/test/rules/coh007-archive.test.mjs:256` ("an archived task keeps its discussion readable and freezes every comment write" — `getDoc` *and* `getDocs` succeed while every write fails). `photos` is a plain array on the task document, returned by the same read as the task, so it has no separate read path. What remained was React rendering an array it already holds — no data and no authorization dependency — and since tasks do not require comments or photos (owner, 2026-09-10), waiting to observe one organically could have waited indefinitely. Carrying it further would have been tracking for its own sake. (2) *DEC-2026-018's tripwire* — **the condition was reworded rather than instrumented**; see that decision's 2026-09-10 amendment, which also records two measurement traps so the same telemetry is not re-proposed. **Still open, and NOT part of COH-007:** COH-008's client backlink cleanups (its gate is UNMEASURED — zero errors but zero real traffic; owner decision still needed on the criterion).
- **Place-model convergence (Shape B)** — DEFERRED 2026-06-24. Room-scoped inventory shipped as **Shape A** (optional `item.roomDocId` link; see CHANGELOG + `docs/ROOM-CALENDAR-PLAN-2026-06-23.md` Phase 6). The full merge (make `rooms` the single canonical place model; repoint every free-text `location` consumer — Items/Supplies filters, Insights by-location, Accountability audits, CSV/print exports) is **not worth doing speculatively**: prod has 0 rooms today and ≤14 location strings/church, so there's no data to converge and no demand. Revisit ONLY if a feature needs a hard room↔inventory link beyond what Shape A gives; cheapest migration window is *before* churches accumulate room data. ~~Trivial sub-item — add `roomDocId` to **supplies** too~~ — ✅ **SHIPPED 2026-07-08** exactly as scoped (Space select in add/edit + `sup_spaceFilter` + 🏛️ detail row + CSV `roomName` column + Move-to-Inventory carry-through; no rules/functions deploy; build + lint clean). See CHANGELOG 2026-07-08.
- ~~**SEO internal-link rewire** for volunteer-coordinator-role-guide post~~ — ✅ **DONE + VERIFIED 2026-06-26.** Rewire code shipped earlier (13 `related:` fields + curated `relatedPosts` selector with the loser-post exclusion in `BlogPost.jsx`); the overdue re-verify confirms it worked: volunteer-coordinator **22.8 → 12.2** (page 1) and facilities-management-guide **25.7 → 18.6** — both in the predicted band, clearing the doc's "below pos 18 = internal linking did its job" success bar. Remaining lever for further gains is **external backlinks** (the separate `project_blog_indexation_push` track), NOT this item. (`docs/SEO-REFOCUS-2026-05-26.md` has the dated result.)
- **Firebase billing budget alert** — Google Cloud Console setup (no code), project `church-inventory-9615c`. Console-only click-path is ready to hand to the owner; remove this + the CLAUDE.md TODO once a budget+alert is set.
- **E2E owner-tab gate decision** — L9 test skipped; hardcoded owner emails in `SettingsPage.jsx`.

## Shepherd Hub deferred
- **Level-2 note encryption** — shelved/accepted-risk (only John has DB read). May reopen on SLA/compliance review. (`docs/SHEPHERD-HUB-PLAN.md`)
- **Household grouping** — PCO households not synced; v1 limitation.

## Accepted / won't-ship & known limitations
Private-task-comment Firestore-rule limitation, contractor self-logging deferral, app-level MFA, one-time PCO cleanup write-pass, push-based recurring rostering (out of scope). Documented in the source plan/audit docs — do not re-surface as "open."

### OPEN QUESTION — can one human be more than one tracked `accessPeople`? (unresolved)
The `accessPerson.userId` link is **not** DB-enforced as 1:1, and we **do not yet know** whether a single human is ever *legitimately* tracked as two separate `accessPeople` docs (e.g. a paid **contractor** with an `hourlyRate` who is *also* a tracked **volunteer** with separate compliance). Until that product question is answered:
- **We are NOT enforcing 1:1.** Enforcing uniqueness would block the multi-tracking case if it turns out to be legitimate. The defensive aggregation below is the chosen model instead (and the server's `isAccessEligible` already aggregates).
- **Gating surfaces aggregate correctly across ALL of a uid's tracked docs** (2026-06-23): eligibility / `shiftReadiness` (Event-Day), `Person.complianceStatus` (Team Members badges), Settings → My Compliance. These read every `linkedTrackedIds` doc, matching the server.
- **Known remaining lossiness (display-only, currently latent — no multi-tracked data exists):** `buildPerson` still derives `roles`, `hourlyRate`, `personType`, `active`, and `contact` from the **first/representative** tracked doc only (see the comment in `src/lib/people.js`). `roles` would be the one unambiguously-correct thing to union across all docs; `hourlyRate`/`personType` are genuinely ambiguous under multi-tracking (a contractor rate shouldn't apply to a volunteer shift) and need a product rule, not a naive merge. **Do not "fix" these speculatively** — revisit only once the open question is answered and real multi-tracked data exists to design against. See `docs/AUDIT-POST-0611-2026-06-23.md` (MED-2) + CHANGELOG 2026-06-23.
