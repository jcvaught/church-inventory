# ChurchOpsHub AI Workboard

This board coordinates bounded work between Codex and Claude. It does not
replace `docs/backlog.md`, which remains the canonical product backlog.

## Workflow

`Proposed` → `Ready` → `In progress` → `Review` → `Verified` → `Merged`

- A task may enter **In progress** only after it has one owner, acceptance
  criteria, a branch, and no unresolved file-scope conflict.
- Default assignment (DEC-2026-011): **Claude implements, Codex reviews** — the
  plan before implementation, the implementation before it reaches the owner.
- The owner completes `docs/AI-HANDOFF-TEMPLATE.md` before moving a task to
  **Review**.
- The reviewer reports findings by severity. Ownership stays with the
  implementation owner unless explicitly transferred.
- **Merged** does not imply **Deployed**. Deployment is Claude's under
  DEC-2026-014; changes that mutate production data are the owner's to approve
  and remain a separate, explicit step.

## Active Tasks

### COH-022 — Small Groups Hub: attendance and what changed

- Status: **Built, not deployed** (branch `coh-022-groups-attendance`). Owner approved the scope 2027-01-01, including sorting by last came.
- Plan: `docs/COH-022-SMALL-GROUPS-ATTENDANCE-PLAN-2027-01-01.md`. Owner: Claude · Reviewer: Codex (plan and code; findings fixed).
- Verified: unit 356, rules 225, handlers 191, lint 0 errors, build. Driven in the local emulator with invented people (laptop and phone width),
  including removal with the page open. **Not yet run on real Planning Center data**: check the first live sync's totals against the plan.
- Release order: functions and rules, one sync, then merge (web).

### COH-021 — Small Groups Hub with a map

- Status: **Live 2026-12-31** (owner approved). Rules, `syncSmallGroups`, `refreshSmallGroups` and the web page deployed; access list set for two people.
- Live checks: first sync on the deployed function ok (677 people, 589 placed, 15 groups); unsigned call 401; signed-out reads refused; new build
  served with map images allowed. **Not yet checked:** a listed person opening it on the live site, and the first nightly run.
- Plan: `docs/SMALL-GROUPS-HUB-PLAN-2026-12-31.md`. Owner: Claude · Reviewer: Codex.
- Verified: unit 348, rules 225, handlers 188; lint 0 errors; build. Real Planning Center data synced twice into the local emulator
  (589 of 677 placed, 160 KB, 35 s then 20 s) and the app driven there as a listed manager (laptop and phone) and an unlisted admin,
  including removal while the page was open.
- Release order: functions and rules, then `scripts/setup-small-groups.cjs --apply`, first sync, then merge (web). Check the callable's invoker.
- Concentration files: `functions/index.js` gets only two thin exports (they need its secrets and wrappers); `App.jsx` one hook call.

### COH-020 — Inventory quantities, spots, uncounted supplies, and FXCC's sheet import

- Status: **In progress**. Batches A to D merged 2026-12-31 (receipts below). Next: Batch E (import preview), not started.
- Batch B receipts: web `8dc9643` confirmed live in a browser; `getAttentionDigest`, `sendWeeklyAttentionDigest`, `sendWeeklyInsightsDigest`
  deployed after it, invokers intact (callable probe 401 JSON). Codex reviewed twice: dialog fix and manager check on removal added; two people
  renaming one entry to different names at once is accepted (CHANGELOG). Gemini reviewed 2026-12-31 (see below). The digests' first scheduled run
  on the new code had not happened when this was written.
- Batch C: 325 unit and 180 handler tests; emulator run as admin, manager and member (member at phone width), including two people taking
  the same units at once. Codex (`gpt-5.6-luna`, high; `gpt-5.6-terra` is no longer on the account) found six: four fixed; one was wrong
  (a failed log write does not fail the save); one accepted (a tab from before the deploy can retire an item that has loans).
  Web `d3492f8` confirmed live in a browser; the three digest functions deployed after it (callable probe 401 JSON). Their first scheduled
  run on this code had not happened when this was written. Gemini reviewed 2026-12-31: nine fixes across B and C, web only (CHANGELOG); `c877182` confirmed live, Codex reviewed.
- Batch D: 338 unit tests; emulator run as admin and manager (laptop) and member (phone): overbooking, repeats, Approve against a booking
  approved elsewhere, two people checking out one reservation at once, partial and last return, room hold, Space rename, bundles, and a bundle
  retry after a forced failure. Codex (`gpt-5.6-luna`, high) reported five: one fixed (borrower editable on a bundle retry); two not
  reachable or no such data; one intended (a future-dated loan holds its units now); one left (digest quantity, CHANGELOG). **Gemini review
  owed**: quota exhausted, resets about 2027-01-03. Handler and rules suites not run: no functions or rules changed.
  Web `3ce77b0` confirmed live (build id and Batch D text in the served Reservations and Coordination files).
- Plan: `docs/COH-020-INVENTORY-QUANTITIES-IMPORT-PLAN-2026-12-31.md`. Owner: Claude · Reviewers: Codex, Gemini.
- Scope: Items, Supplies, Reservations, Coordination, Dashboard, Insights, Accountability, Settings lists, `itemTransitions.js`, both `attention.js`.
  No rules change. The import writes production data and needs its own yes.

### COH-019 — Calendar feed returns 500 (missing `workItems.dueDate` index)

- Status: **Deployed 2026-12-27** (`2e0a2d2`; indexes + rules). Direct queries and the subscriber's feed verified (200, event count matches). Plan reviewed by Codex + Gemini, diff by Codex.
- Plan: `docs/COH-019-CALENDAR-FEED-INDEX-PLAN-2026-12-27.md`. Owner: Claude · Reviewers: Codex, Gemini.
- Scope: `firestore.indexes.json`, one unit test, CLAUDE.md index section. No function code.
- Google Calendar's own fetch returned 200 (2026-12-28 02:39 UTC). Left: the owner resolves Sentry JAVASCRIPT-REACT-1R.

### COH-018 — Inventory hub review and fixes

- Status: **Batches 0, 1 and 2 shipped 2026-12-24** (web only; no rules/functions). Batch 2: sandbox checks pass as admin, manager and member at laptop and phone width; Codex reviewed. **Gemini review owed**: its quota was exhausted, resets about 2026-12-27. Batch 3 not started.
- Plan: `docs/COH-018-INVENTORY-HUB-PLAN-2026-12-24.md`. Owner: Claude · Reviewers: Codex, Gemini.
- Next: Gemini on Batch 2 (`git show` the "restore retired items" commit), then Batch 3 (form labels). Still needs a real phone: camera scan, label printing, AI photo ID.

### COH-017 — New Google users greeted as "Account incomplete"; popup glitch; typo signs user out

- Status: **Shipped 2026-10-31** (web-only; no rules/functions). Reviews: Codex ×3 (final round's blocker fixed: known failure codes never recovered), Gemini ×2. Details: docs/CHANGELOG.md 2026-10-31.
- Trigger: Sentry 2026-10-31 — JAVASCRIPT-REACT-1F (regressed), 1N/1P (`@firebase/auth` 12.13.0 "Pending promise was never set"), and -Q (4 accounts in Oct, each seconds after account creation). Read-only prod check: 2 of 4 finished (created a church), 2 never did (one real prospect 2026-10-31).
- Cause: every first-time Google user lands on ProfileMissingScreen (App.jsx checks `user && profileMissing` before AuthScreen) and fires the stuck-signup warning; a mistyped code there signs them out (S-11); a popup that throws after Firebase signed the user in shows "sign-in failed".
- Change: age-gate the warning (`NEW_ACCOUNT_GRACE_MS`, 10 min); drop the duplicate loginWithGoogle message; recover when `auth.currentUser` is set after a popup error; `registerWithGoogle({ signOutOnFailure })`, false from ProfileMissingScreen; welcome copy on that screen.
- Owner: Claude · Reviewer: Codex (+ Gemini). Accepted gaps: invite URL opened while already signed in without a profile; no alert for signups abandoned inside 10 min.

### COH-016 — Personal MCP server so ChatGPT can work John's tasks
- Status: **Deployed + verified 2026-10-15** — functions + rules live, signBlob IAM granted (owner-approved), live MCP round trip with a temporary key passed (44 tasks listed; reassign / bad status refused at the MCP layer). **In daily use:** John's real ChatGPT desktop round trips 2026-10-19/20, then broke when a reboot wiped the `launchctl setenv` key; fixed 2026-10-22 with Keychain + LaunchAgent (see functions/CLAUDE.md), round trip re-confirmed in mcp logs. Live key `00a7b355…` expires 2027-01-20 (calendar reminder 01-13). Open: John revokes the orphaned 10-15 key `ded1d5a1…`. Owner: Claude (Sonnet 5.5 built; Codex reviewed plan ×2 and diff ×3).
- Branch: `claude/coh-016-chatgpt-mcp`. Plan: `docs/COH-016-CHATGPT-MCP-PLAN-2026-10-15.md`.
- Plan review: Codex ×2 (REWORK, REWORK); every finding verified against code and folded in. Diff review ×3 (REWORK each): atomic recurrence, honest list cap, rate-limit boundary fixed; transaction→precondition rewrite after production refused REST transactions; final round settled by production measurement (`verify-coh016.cjs` 26/26, `verify-coh016-race.mjs` 8/8 ×2).
- Acceptance: plan §8 tests green; §9 production verification against `e2e-test-church`;
  one real ChatGPT desktop round trip by John. John-only (uid allowlist).

### COH-012 — Flat pricing, entitlement collapse, review disposition

- Status: **Parts A + B COMPLETE 2026-09-18.** A.3, A.4 (0a, 0b, 1–5), A.5
  shipped + deployed 09-17. **2026-09-28 correction (owner-approved):** the
  09-17 notice was NEVER DELIVERED — Brevo rejected every churchopshub.com send
  09-08→09-28 (DMARC lacked Brevo's `rua`; fixed 09-28). To keep the Terms'
  own 14-day notice promise (§15), the effective date moved **10-01 → 10-12**,
  Highland's trial was extended **09-29 → 10-12**, and the notice was re-sent
  09-28 to the same 3 accounts (2 tenants are abandoned — no Auth user).
  Part B (activityLog timestamp lanes) shipped 09-18 — **both** the weekly
  digest AND the in-app Insights hub now read both lanes; the client's earlier
  "fix" had a dead string lane (measured 0 rows in production). Plan at rev 10.
  `identifyItem` redeployed 2026-09-18 — backlog item 9 closed (key consolidated
  on Secret Manager). **Watch: Highland's expiry — now 2026-10-12 (extended
  09-28, see above) — first production exercise of the lapsed path.**
- Plan: `docs/COH-012-PRICING-AND-REVIEW-DISPOSITION-PLAN-2026-09-16.md` (rev 10)
- Decisions: DEC-2026-021 (flat $5 model), DEC-2026-022 (review disposition);
  owner #8 (Terms notice: email on A.5 ship day, effective +14d) and #9
  (grandfather TrueNorth — **approved 2026-09-17**) recorded in the plan.
- Plan review: Codex ×5, all REWORK, all findings verified and closed. Round 5
  (post-A.3, against the live tree) found a rules regression A.3 introduced
  (B14 — expired trials keep rules-level Jobs access; first affected Highland
  **2026-09-30**), a fourth inventory miss (B15 — table retired for
  `scripts/entitlement-inventory.sh`), and that "repoint SettingsPage,
  behavior-preserving" was a contradiction (B17 — A.4.0 split into 0a/0b).
- **Next action:** Part B — `sendWeeklyInsightsDigest` (`functions/index.js`)
  dual-lane timestamp query + parity helper + both-lanes regression test.
  FXCC-facing, independent of everything above.
- **Owner write, DONE 2026-09-17:** TrueNorth grandfathered
  (`Nxy6GTxK0bhuDy97lWFCwECmWg43-church`, `trialWarningEmailSentAt` preserved).
- **Independent of all of the above:** Part B — `sendWeeklyInsightsDigest`
  (`functions/index.js:2308`) filters a Timestamp field with a string and is
  computing over 173 of FXCC's 213 in-window activity rows. FXCC-facing,
  unshipped, no dependency on the pricing work.


### COH-015 — Comment + care-thread attribution (backlog #7)

- Status: **✅ DEPLOYED + VERIFIED 2026-09-26.** Web build `4f5f70b` live →
  rules deployed → `node scripts/probe-attribution.cjs` 16/16 PASS (throwaway
  `e2e-` users in e2e-test-church; self-cleaning) → real-UI check
  `work-unification-gaps.spec.js` "unified comments" PASS. Rules tests 192/192.
  DEC-2026-025.
- Owner: Claude · Reviewer: Codex (3 adversarial rules rounds + 1 post-ship
  round; all findings closed or dispositioned — see CHANGELOG 2026-09-26)
- Same session, related: `notifyAdminsOfNewMember` now claims before sending
  (one notice per member under redelivery; 4 handler tests, 140/140; verified in
  production). COH-013 Part C measured 0 exposed and deferred behind a trigger.
- Open, owner's call: automatic retry for a failed new-member email (today it is
  lost; Sentry records it).
- ~~Filed, not built: a non-admin task creator cannot delete their task once
  anyone else has commented~~ — ✅ fixed + deployed 2026-10-01 (rules-only;
  `scripts/probe-task-delete-cascade.cjs` 6/6 in production).

### COH-014 — Shepherd access: own church only, revoked on roster save (backlog #3)

- Status: **✅ DEPLOYED + VERIFIED 2026-09-24.** All 7 rollout steps done in
  order: access list backfilled (11 emails / 8 elders, read-back matched) →
  6 functions deployed, each onCall probed 401 JSON → client merged to main
  (`ccd528e`) → `--check` IN SYNC → rules deployed → `--check` IN SYNC →
  production probe `scripts/probe-coh014-shepherd-access.cjs` 3/3 PASS in
  `e2e-test-church` (listed → 200; FXCC → 403; removed from the list with the
  same `elder:true` token → 403; probe user + access doc cleaned up). Built
  2026-09-23; Codex implementation review 2 rounds (R1 REWORK → fixed: map-keys
  `in`, email-less token, rollout order; R2 → drift repair + rollback
  procedure). Owner decisions 2026-09-23: whole directory of the elder's own
  church, nothing cross-church; John's admin access limited to FXCC.
  DEC-2026-024.
- Owner: Claude (implementation) · Reviewer: Codex (plan: 2 rounds, closed;
  implementation: pending)
- Plan: `~/.claude/plans/most-of-those-mcp-velvet-book.md` (session plan file)
- Measured before build (2026-09-23, read-only): 8 elders / 11 emails on the
  roster; Reed + Cesone signed in, both verified, FXCC, active, claimed; they
  are the only claim holders; both of John's accounts have FXCC profiles; the
  live roster passes `validateRoster`.
- **Deploy order (staged — pushing to main IS the web deploy).** Revised twice.
  The access doc is inert under today's code (nothing reads it), so it goes
  FIRST — otherwise the new `claimElderRole` finds no list and strips Reed's or
  Cesone's claim on their next sign-in. And until the rules deploy an OLD bundle
  can still write the roster directly without the list following, so a drift
  check runs after the rules.
  1. **Owner go:** `node scripts/backfill-shepherd-access.cjs --apply`.
  2. functions: `saveShepherdRoster`, `claimElderRole`, `setElderAssignment`,
     `exportMyShepherdNotes`, `refreshShepherdPeople`,
     `purgeElderShepherdNotes`; curl-probe each onCall for 401 JSON (IAM strip).
  3. merge + push the client (roster editor → callable).
  4. **Gate:** `node scripts/backfill-shepherd-access.cjs --check` must print
     IN SYNC. On DRIFT: `--repair`, then `--check` again. Owner: don't edit the
     roster between step 1 and step 5.
  5. `firebase deploy --only firestore:rules`.
  6. `--check` again (catches a stale-tab roster write between 4 and 5). On
     DRIFT: `--repair` + `--check`; the deploy is not complete until IN SYNC.
     After the rules deploy the roster is server-written only, so drift cannot
     recur.
  7. Production probe with a throwaway user in `e2e-test-church`: listed →
     allowed (`count()` over REST); FXCC → denied; removed → denied at once
     while the old token still carries `elder:true`. Clean up in `finally`.
- **Claim scope (Codex):** "revoked at commit" holds for every request that
  STARTS after the commit. A callable already past its authorization check —
  e.g. `setElderAssignment` mid-PCO-write — finishes. Accepted: the window is
  one request long, and the same is true of any authorization check.
- Rollback: rules first (`git show <prev>:firestore.rules` + deploy). The
  functions and client stay on the new contract — they only need the access doc
  to exist and be correct, which the old rules never touch. A deleted or
  corrupted access doc is recovered with `backfill-shepherd-access.cjs --repair`
  (derives it from the roster); until then every elder is denied (fail-closed).
  Full revert = revert both commits and redeploy functions, client, rules.

### COH-006 — Enforce private and shared task visibility

- Status: **COMPLETE — all four gates deployed and verified in production
  (gate 4: 2026-09-03).** **Gates 1 and 2 are done in production
  (2026-09-02).** Gate 1: client, indexes (composite probed present), functions,
  and rules all deployed. Gate 2: backfill executed — 90 tasks across 6 churches,
  90 applied, 0 skipped, verify 0 outstanding against an independent aggregation
  baseline of 90, and a field-by-field spot check found 0 projection mismatches.
  Backup and manifest are at `~/apps/coh006-migration/`. **Gate 3 is deployed
  (2026-09-02)**, `main` at `69e7390`. Before the owner-authorized deployment,
  Gate 4 reached the following reviewed release state. Gate 4 trail:
  implementation `2711ff4` → review `285d204`
  (`docs/COH-006-GATE4-REVIEW-2026-09-03.md`, changes requested) → fixes
  `05a9dc8` → re-review `c3fe8a6`
  (`docs/COH-006-GATE4-REREVIEW-2026-09-03.md`, rules approved / release package
  incomplete) → release-package plan review `ccefde2`
  (`docs/COH-006-GATE4-RELEASE-PACKAGE-PLAN-REVIEW-2026-09-03.md`) → release
  package **R = `f4c890d`** → handoff **H = `ef15bb2`**
  (`docs/COH-006-GATE4-HANDOFF-2026-09-03.md`) → package review **`f5e1dbe`**
  (`docs/COH-006-GATE4-PACKAGE-REVIEW-2026-09-03.md`), **APPROVED for the
  deployment gate, no findings and no additional test cases**. All four Codex
  reviews are **published**: `origin/codex/gate4-rereview` at `ccefde2` and
  `origin/codex/coh-006-gate4-package-review` at `f5e1dbe`. The package is
  published on `origin/claude/coh-006-gate-4` at `ef15bb2`.
- **DEPLOYED 2026-09-03, owner-authorized.** Executed in the reviewed order:
  project targeting verified (the Firebase CLI's active project was
  `courtclimber`, so `--project church-inventory-9615c` was passed explicitly);
  prior ruleset `bd3e029f` recorded; baseline **independently re-established at
  92** by aggregation and `--verify --baseline 92` passed 92/92 with 0
  outstanding; `firestore:rules` deployed at **23:39:42Z** as ruleset
  **`db4736ab-3747-47f4-9fe1-07ec92878ba8`**, confirmed by reading the deployed
  source back (11 `hasAny`, 9 `canSeeWorkItem`); canary admitted all five client
  query shapes; the full probe passed with **0 failures**; merged to `main` as
  `a9b7ffc`; Vercel production `dpl_6LX91hZMgWMoJf1BGpyFz7MHbk5s` READY; the Help
  Centre smoke confirmed the new server-enforcement copy live and the pre-fix
  warning gone. **Auditable evidence — exact commands, the prior ruleset id, and
  a SHA-256 comparison proving the deployed source is byte-identical to
  `firestore.rules` at R — is in
  `docs/COH-006-GATE4-DEPLOY-RECEIPT-2026-09-03.md`.**
- **One defect found during the deploy, in the probe rather than the rules —
  and my first diagnosis of it was wrong.** ADMIN's `own` listener timed out
  while its identical one-shot query returned the exact expected set. I attributed
  it to a warm cache removing the need for a server round-trip and fixed it with
  the `admin-private` fixture (`bcb0fc2`). Codex's post-deploy review `0f41b46`
  showed that reading is unsupported: `onSnapshot()` lacked
  `{ includeMetadataChanges: true }`, which defaults to false in Firebase 12.13.0,
  so a backend confirmation changing only sync metadata raised no second callback.
  A warm cache and a dead listener were indistinguishable to the probe, and
  `admin-private` only masked it under the current ordering. Corrected by enabling
  metadata events on the probe's listener oracle, with
  `scripts/verify-coh006-listener-oracle.mjs` as an ordering-independent
  regression: metadata events on, both listeners are server-backed; off, both time
  out while the one-shot still succeeds. `admin-private` stays for its security
  value. False-negative defect only — every listener in the passing run produced
  an exact `fromCache === false` snapshot, and the deployed rules are unaffected. Amended twice from Codex reviews:
  `docs/COH-006-PREIMPLEMENTATION-REVIEW-2026-08-31.md` (seven findings, all
  verified and accepted; owner calls in **DEC-2026-010**) and
  `docs/COH-006-PLAN-REVIEW-ROUND2-2026-08-31.md` (four further amendments, all
  accepted; the sharing-policy call is **DEC-2026-012**). Codex approved the
  comment design, the digest policy, and the gate-3 filter removal as written.
- Owner: **Claude** (reassigned 2026-08-31, DEC-2026-011 — Claude implements,
  Codex reviews)
- Reviewer: Codex — reviews the plan before implementation and the
  implementation before it reaches the product owner
- Branch: `claude/coh-006-task-visibility`, from `main` at `f370abc`, which
  already carries the interim store filter and the skipped spec (see "Already
  landed"). The abandoned `codex/coh-006-task-visibility` is an ancestor of
  `main` and holds no unmerged work.
- Authorized by: DEC-2026-008 (shared must be enforced), DEC-2026-009 (private is
  not enforced against an unconstrained list), DEC-2026-010 (review dispositions).
  Owner decision 2026-08-31: **one task, not staged** — the deploy is already
  staged client-then-rules as in COH-002, and the backfill is a separately
  approved migration step regardless of task boundaries. One task, four deploy
  gates: see Rollout.
- Problem: `src/useFirestore.js` subscribes to the whole `workItems` collection
  with no constraints. Measured in production: a direct `get` of another
  member's private task is denied, but the unconstrained list and `onSnapshot`
  both deliver it (`fromCache=false`). Private and shared are therefore UI-level
  only. The tenant boundary is intact. Treat the *mechanism* (disjunctive,
  content-dependent read predicate) as a hypothesis, not a measured fact — the
  deployed ruleset was never pinned (DEC-2026-009 second addendum). Verify it
  before relying on the causal story.
- Already landed on `main` (Claude, commit `9c0f862`) — do not redo, and read
  before touching the central file:
  - `src/utils/taskVisibility.js` `canSeeTask()` — the visibility predicate,
    extracted from `WorkBoard` unchanged.
  - An **interim** application of it at the store boundary in `useFirestore.js`,
    so private/shared tasks stay out of Global Search, Event Day, exports, and
    the attention panel. Not authorization. **Remove it at gate 3** so the
    constrained queries are the single enforcement path.
  - `e2e/authenticated/private-visibility-listener.spec.js` carries `test.skip`.
  - Help Centre and `CLAUDE.md` state that visibility is not yet a security
    boundary and that comments are member-readable regardless of it.
- File scope: `src/useFirestore.js` (**declared central file**),
  `src/pages/hubs/WorkBoard.jsx`, `src/utils/taskVisibility.js`,
  `firestore.rules`, `firestore.indexes.json`, a backfill script under
  `scripts/`, `functions/index.js`, `functions/lib/attention.js`,
  `functions/test/attention.test.mjs`, `functions/test/rules/`,
  `e2e/authenticated/`, `docs/DATA_MODEL.md`.
- Required work:
  1. Add `sharedWithUids` and `assigneeUids` (plain uid arrays — rules cannot
     search the existing `[{uid,name}]` object arrays). Written by **every**
     creation path: New Task modal, kanban quick-add, paste-import, recurring
     generation, templates, and reservation-created setup tasks.
  2. Backfill both fields on existing tasks and normalise missing `visibility`.
     Production migration — backup, dry run, validation queries, rollback, and
     explicit owner approval before execution. The backfill must be idempotent,
     and a delta pass must cover documents created during the transition.
  3. Replace the single unconstrained subscription with rule-compatible
     constrained queries, merged and de-duplicated, preserving maintenance
     delivery from the same collection and collapsing to one loading-readiness
     signal. The query set, with the gate-1 review's H-1 correction:
     `type == 'maintenance'`; `visibility == 'team'`; `createdBy == uid`;
     `assigneeUids array-contains uid`; and **`visibility == 'shared'` AND
     `sharedWithUids array-contains uid`** — the shared listener needs both,
     because `sharedWithUids` alone can match a private task carrying a stale
     recipient, and Firestore judges a query against its potential result set,
     not against what the supported UI writers happen to produce. The gate-2
     backfill will itself project stale `sharedWith` arrays onto private tasks,
     so such documents will exist.
  4. Update the `workItems` read rule to honour `sharedWithUids` and
     `assigneeUids`; the Help Centre states assignees always see their tasks,
     which the current rule does not honour.
  5. **Close the update-rule self-grant path (review H-1).** `firestore.rules`
     currently lets any active member update any task whose existing and
     resulting visibility are both non-private, so a member who learns a shared
     task's ID can write their own uid into either projection and then satisfy
     the new read rule. Write authorization does not imply read authorization.
     Pinning the projections against their `[{uid,name}]` sources is not
     expressible — rules cannot map over an object array. Require instead that
     the caller is **already authorized on `resource.data`** (creator, assignee,
     shared recipient, or team) before any update is allowed; self-grant then
     fails because the pre-update document does not authorize the caller.
     **DEC-2026-012**: an already-authorized person may widen access, so the
     rule deliberately does not pin the projections to their object-array
     sources, and the uid arrays are canonical for authorization. Adversarial
     rules tests must cover an outsider, an existing recipient, an assignee, a
     creator, and a team member **separately**, including a direct update by a
     member who cannot read the task.
  6. **Gate work-item comments on parent visibility (review H-2, owner decision
     DEC-2026-010 — in scope).** `firestore.rules` lets every active member read
     and create comments under every `workItems` document, so private task
     discussion stays readable even after the parent read is fixed. Gate
     read/create/update/delete on authorization to the parent doc via a rules
     `get()` — deterministic from the `itemId` path variable, so it also holds
     for the subcollection list. Preserve the maintenance-comment workflow:
     maintenance items have no visibility model and stay member-readable.
     Direct-SDK tests proving an unauthorized member can neither read nor create
     a comment under a private/shared task. If comment author identity and
     security-sensitive timestamps are not pinned in this task, record that as an
     explicitly accepted residual.
  7. **Stop private task titles reaching the weekly attention digest (finding
     C-1, DEC-2026-010).** `gatherAttentionSignals` (`functions/index.js`) reads
     the entire `workItems` collection with the Admin SDK and passes overdue task
     titles into `buildDigestSignals` → `examples`, which is emailed to church
     admins and sent to the Claude API. Cloud Functions bypass rules, so items
     3-6 do not close this. The digest is one payload for all admins, so
     per-recipient filtering does not apply — exclude private and shared tasks
     outright. `functions/test/attention.test.mjs` pins the digest shape
     byte-for-byte and will need updating; overdue/dueThisWeek counts change.
     **Filtering the inputs is not enough** (round-2 M-2): the generated digest
     is cached at `churches/{churchId}/aiDigests/current` and reused for the rest
     of the ISO week, so a payload built under the old policy stays eligible.
     Add a policy version to the cache-eligibility check so an old-version cache
     misses and is rebuilt. No production-data edit is needed. Deploy this in
     gate 1 — it is additive and independent of the projections.
  8. Add the Firestore indexes the new queries require, and probe them against
     production after deploy — `firebase deploy --only firestore:indexes`
     silently skips two index kinds (see CLAUDE.md Known Pitfalls).
     **Corrected by the gate-1 review (H-1).** An earlier version of this entry
     expected no composite index, on the reasoning that every query carried a
     single constraint. The shared listener needs two (`visibility == 'shared'`
     plus `sharedWithUids array-contains uid`), so a COLLECTION-scope composite
     on those fields is declared in `firestore.indexes.json` and ships in gate 1.
     The other four queries remain single-constraint and should be served by
     automatic single-field indexing. That last clause is still an expectation,
     not a measurement: probe production before gate 3 removes the old reader —
     a missing index fails the query outright, and COLLECTION-scope composites
     are exactly the kind `firebase deploy` skips silently.
- Rollout — four gates inside this one task (review H-3). No existing document
  carries the uid projections, so a combined writer+reader deployment would hide
  legacy shared and assigned tasks until the backfill finished, and running the
  backfill first races documents created before the deploy:
  1. Deploy the additive projection writers, the indexes the new queries need,
     the attention-digest fix with its cache version, a transitional additive
     read rule, **and the task create-shape rule** (DEC-2026-013 — moved here
     from gate 4 to close the concurrent-create race the backfill scan cannot;
     a stale tab's creates are denied until it reloads). Deploy order inside the
     gate: Vercel client first, then indexes and functions, then rules — so a
     freshly loaded tab is never denied by a rule its bundle cannot satisfy. The transitional rule is required (round-2 H-1): the
     current rule authorizes a private task to its creator only, so the gate-3
     assigned-to-me query would be denied for a private task assigned to a
     non-creator during the gate-3-to-gate-4 interval. It must admit every new
     constrained query while remaining compatible with the old unconstrained
     client. Identify the transitional and final rulesets separately in the
     handoff, and test the gate-3 client against the **transitional** rules.
  2. Back up → dry run → execute the idempotent backfill → validate, then a delta
     validation for documents created during the transition. Because gate 1 now
     enforces the create shape, no client can add an unprojected task once gate 1
     is live, so the delta pass is closing a bounded set rather than racing an
     open one. `--verify` still says on every run that it is not proof of
     coverage at cutover; that caveat is now about stale *updates*, not creates
     (DEC-2026-013's "what this does not fix").
  3. Cut clients over to the constrained, merged read path only once projection
     coverage is complete, and remove the interim store filter in the same
     change. If gates 1 and 3 cannot be separate client deployments, a feature
     flag or equivalent cutover gate is required. Codex's conditions for removing
     the interim filter: projection coverage passed including the final delta
     check; transitional rules admit every query; every query has produced its
     initial snapshot before the single loading signal resolves; and the merge
     tracks membership per query source, so a document dropping out of its last
     qualifying listener leaves the merged store rather than lingering in a
     dedupe cache.
  4. Deploy the restrictive **read**, **update**, and **comment** rules once the
     compatible client is live. The create rule already shipped in gate 1 per
     DEC-2026-013.
  Rollback must account for clients on both sides of the gate-3 cutover.
  Transition tests must cover a gate-1 writer, a stale pre-gate-1 writer, and the
  gate-3 reader.
- Downstream consumers that must not regress: Global Search, Event Day,
  occurrence/ICS generation, the attention engine, Reservations' linked setup
  tasks, Timesheet's maintenance links, CSV and calendar exports, and
  `WorkBoard`'s per-detail listeners after a visibility or assignment change.
- Acceptance criteria:
  - Unauthorized members cannot self-grant access by writing either uid
    projection, proven by adversarial rules tests.
  - Parent visibility governs work-item comment reads and writes, proven by
    direct-SDK tests.
  - Private and shared task titles no longer reach the attention digest.
  - Legacy and transition-period documents stay visible to their legitimate
    creator, recipients, and assignees throughout the rollout.
  - `e2e/authenticated/private-visibility-listener.spec.js` is rewritten and
    unskipped, and it exercises the **new** query set rather than only proving
    the obsolete unconstrained query no longer returns the probe. It must
    (review M-1): assert exact expected outcomes and error codes instead of
    treating every error as non-disclosure; fail on listener timeout and assert
    the expected completion mode; assert server-backed metadata; retain the
    direct-get and cross-tenant controls; add positive cases proving team,
    creator-owned, explicitly shared, and assigned tasks ARE delivered; and add
    negative cases for private tasks and for shared tasks where the caller is not
    a recipient.
  - Emulator rules coverage for the new predicates, with the documented caveat
    that emulator list results are not containment evidence.
  - A two-account production verification, owner-authorized, covering both
    `getDocsFromServer` and `onSnapshot`.
  - A stale client's task create is denied at gate 4 rather than producing a
    document the new readers cannot deliver.
  - An attention digest cached under the old policy is rebuilt rather than reused.
  - The default Playwright project is green at handoff, with no skip remaining.
  - Client commits precede rules commits; lint/build/test:rules/test:unit
    recorded; SHA-pinned handoff that records the four deploy gates separately.
- Gate 4 must also publish the DEC-2026-012 wording in the Help Centre — that
  anyone who can see a private or shared task may add others to it. It was
  written at gate 1 and withdrawn (gate-1 review M-1): the UI still exposes the
  sharing controls only to the creator and admins/managers, and the transitional
  update rule still refuses a private assignee's write, so at gate 1 the sentence
  described a capability that does not exist. If the wording is to claim the
  activity log records a widening, `updateTask` must log the added person —
  today it writes a generic `update_task` event.
- Not in scope: D-2, D-5 (answered "no change"), AC-07/D-4 (closed as intended
  behaviour), and COH-005's D-3/D-7/D-8.

## Proposed Queue

### COH-011 — Deactivation that actually revokes

- Status: **COMPLETE — ALL FOUR STAGES DEPLOYED AND VERIFIED IN PRODUCTION
  2026-09-10.** The one known gap (`identifyItem`, below) closed 2026-09-18. Owner: Claude · Reviewer: Codex (plan reviewed before
  implementation, DEC-2026-011 — **changes requested**, all applied).
- Priority: **#1** under DEC-2026-020.
- **The bug, in one line:** the confirm dialog promised a deactivated member
  "will lose access to the app immediately"; `active:false` wrote one Firestore
  field and nothing else.
- **Seven bypasses, all now closed in rules:** Storage reads, `users` reads,
  `publicRequests` read/update/**delete**, the church parent `get`, roster
  self-reads, `users` delete (BOTH arms — any inactive user could self-delete),
  and the `users` update admin arm.
- **The one neither review caught, found while inventorying:** *a deactivated
  admin could reactivate themselves.* The admin arm required only
  `userIsAdmin() && userChurchId() == …` — pinning neither `active` nor `role` —
  and `userIsAdmin()` reads the actor's own still-present `role:'admin'`.
  Deactivation was not enforceable against an admin at all.
- **The one Codex caught that changed the task's size:** **the callables never
  checked `active` either.** ~46 exported functions read the caller's profile
  and checked `churchId`/`role` while ignoring `active`; the whole file
  contained 11 active checks. Firebase verifies a callable's ID token signature
  and expiry, **not its revocation**, so `revokeRefreshTokens` alone leaves an
  outstanding token usable for up to an hour. `assertActiveCaller` now guards 22
  callables. The owner chose the full scope over narrowing the promise.
- `isElder()` no longer trusts the claim alone — Rules cannot retract an issued
  token, and a stale elder claim reaches `medicalNotes`, private notes, care
  threads and `setElderAssignment` (**which writes to Planning Center**).
  Deliberately fail-CLOSED; both production elders were verified to hold active
  profiles before deploying. **Church binding was deliberately NOT folded in** —
  that is the separate Shepherd-scoping item.
- `setMemberActive` replaces the direct write. Ordering is load-bearing both
  ways: deactivate writes Firestore first (a later crash still leaves them
  denied); reactivate enables Auth first (Firestore first could restore access
  to a stale token if the Auth enable then failed).
- Verification: `test:rules` **129/129** (+17), `test:handlers` **87/87** (+13),
  `test:unit` 166/166, lint 0 errors, build clean. All 23 redeployed callables
  probed for the gen-2 `allUsers` invoker strip — all returned JSON, none
  stripped.
- **~~KNOWN GAP~~ CLOSED 2026-09-18 (backlog item 9): key consolidated on the Secret Manager binding, `identifyItem` redeployed with the guard.** Original note: `identifyItem` was the one callable without the guard. Its
  deploy is blocked by a **pre-existing** defect unrelated to this task:
  `ANTHROPIC_API_KEY` is configured BOTH as a Secret Manager binding (declared
  on that function) and as a plain env var (`functions/.env`, which every
  function receives), and Cloud Run refuses the overlap —
  *"Secret environment variable overlaps non secret environment variable."*
  It cannot be redeployed at all today. Fixing it means moving the AI-digest
  path onto the secret binding and removing the `.env` copy, which risks a
  working feature for one function out of 24 — deliberately **not** bundled into
  a security fix. Residual exposure is bounded: a deactivated member's Auth
  account is disabled and tokens revoked, so only an already-issued token works,
  for at most an hour. **Filed as its own item.**
- **STAGE 4 DONE.** `active` is pinned on the `users` update admin arm, so
  `setMemberActive` (Admin SDK, unbound by rules) is the only path. Applied only
  after the web deploy carrying the callable went live (buildId `32e326a`) —
  pinning earlier would have broken Deactivate for anyone on the previous
  bundle. **Verified against PRODUCTION rules**, not just the emulator: an
  active admin in the isolated `e2e-test-church` tenant was denied writing
  `active` on their own profile (`permission-denied`) while a rename on the same
  document still succeeded — proving the pin is narrow rather than a blanket
  denial. `test:rules` 131/131.

### COH-009 — Close COH-007's two recorded follow-ups — ✅ COMPLETE 2026-09-10

- Status: **COMPLETE 2026-09-10. Documentation only — no code, no rules, no
  deploy. COH-007 is now fully closed.**
- Owner: Claude · Reviewer: Codex (plan reviewed before implementation,
  DEC-2026-011) · Authorized by: owner, 2026-09-10
- Outcome: both follow-ups resolved without building anything.
  1. **Losslessness against a task carrying comments or photos — closed on
     existing evidence.** The data half was already proven by
     `functions/test/handlers/archiveCompletedTasks.test.mjs:146` and the
     authorization half by `functions/test/rules/coh007-archive.test.mjs:256`
     (which asserts BOTH `getDoc` and `getDocs` succeed on a frozen task's
     comments). The residual was React rendering an array it already holds.
     Owner confirmed tasks do not require comments or photos, so waiting to
     observe one organically could have waited indefinitely.
  2. **DEC-2026-018's tripwire — reworded, not instrumented.** The deferral
     condition is now demand-based; see that decision's 2026-09-10 amendment.
- **The finding worth keeping:** both items were already covered by tests
  nobody had checked. The first plan proposed a production audit script and
  browser telemetry; Codex's review established that the script tested the
  wrong layer and the telemetry was not a tripwire at all (no budget, no
  reviewer, no alert) and would have measured the wrong quantity
  (`items.length` is deduplicated tasks, not billed reads) through a client
  that lazy-loads after first paint. **Check existing coverage before
  proposing new machinery.**
- Files: `docs/DECISIONS.md`, `docs/backlog.md`, `docs/CHANGELOG.md`.

### COH-010 — Placement rule for the concentration files — ✅ COMPLETE 2026-09-10

- Status: **COMPLETE 2026-09-10. Documentation and policy only — no code, no
  refactor authorized, none scheduled.**
- Owner: Claude · Reviewer: Codex · Authorized by: owner, 2026-09-10
- Outcome: **DEC-2026-019** — placement is decided by cohesion and independent
  testability, never by line count; the stronger default applies to
  `src/useFirestore.js`, the conditional rule to `functions/index.js`. Recorded
  in `AGENTS.md` ("Where new code goes") and enforced through one added question
  in `docs/AI-HANDOFF-TEMPLATE.md` rather than a new review ritual.
- Origin: Codex's 2026-08-28 application review flagged three concentration
  points; no rule had ever been decided.
- **Rejected during review, recorded so they are not revived:** a line-count
  threshold (a sample-of-one number dressed as measurement); a recurring
  "measure the files" review (no owner, no outcome, no enforcement point — the
  same failure mode as the unmeasured tripwire above); `index.js`-as-manifest
  (the deploy-blast-radius argument was factually wrong — `--only
  functions:<name>` already works — and a manifest does not improve cold
  starts); big-bang decomposition; splitting `WorkBoard.jsx`.
- Files: `docs/DECISIONS.md`, `AGENTS.md`, `docs/AI-HANDOFF-TEMPLATE.md`.

### COH-008 — Server-side backlink cleanup on delete

- Status: **COMPLETE — DEPLOYED AND VERIFIED IN PRODUCTION 2026-09-06,
  owner-authorized.** Receipt and evidence in
  `docs/COH-008-HANDOFF-2026-09-06.md`. Both functions live (Gen-2, Node 22,
  us-central1, `RETRY_POLICY_RETRY`). Production verification: both positive
  directions clear in ~3s, and **both security negatives were observed firing in
  production** — a forged link logged `not-reciprocal`, and a rule-valid
  `type:'task'` document at `mnt_v4` logged `id shape does not match source
  kind`. Two corrections came out of the deploy: the retry window is **7 days,
  not the 24 hours** every earlier note on this task claimed (Firebase's own
  warning), and `--force` is mandatory to deploy any function with a retry
  policy. The first verification run FAILED and was NOT a defect — a newly
  created Eventarc trigger is not yet delivering when `Deploy complete!` prints,
  proven by the total absence of a log entry for that delete; it passed in 3s on
  two re-runs once warm. Generalised into `CLAUDE.md` Known Pitfalls.
  **Remaining gate — and it is UNMEASURED, not clean (checked 2026-09-07).**
  The condition is a day of real traffic on `area:backlink-cleanup` coming back
  clean. Logs since deploy: **zero errors, zero warnings — and zero real-church
  invocations.** The only invocations that did any work were the deploy-day
  verifications in scratch churches; the 2026-09-07 invocations came from
  COH-007's own probe scripts deleting unlinked fixtures, so the handler no-oped
  and logged nothing. Zero errors is equally consistent with "it works" and
  "nothing exercised it", which is the same empty-baseline trap as A3's null
  measurement — do not read it as the gate passing.
  **Owner decision needed**, because deleting a linked ticket/job/task is rare
  enough that this gate could wait indefinitely: either keep waiting for genuine
  traffic, or set a concrete criterion (N real clean invocations, or a fixed
  window with the Sentry alert rule confirmed live). The triggers were verified
  in production at deploy with real deletes, including both security negatives
  observed firing, so the risk of removing the client cleanups is already low;
  what is missing is evidence from ordinary use, not evidence of correctness.
- Prior status, kept for the record: **IMPLEMENTED AND REVIEWED — approved with
  follow-up. Awaiting owner authorization for the Cloud Functions deploy.**
  Trail: implementation `e1a7146` → review `040d97d`
  (`docs/COH-008-IMPLEMENTATION-REVIEW-2026-09-06.md`, two High + one Medium,
  changes requested) → fixes `b3a378b` → re-review
  (`docs/COH-008-IMPLEMENTATION-REREVIEW-2026-09-06.md`, **approved with
  follow-up**; H1/H2/M1 closed) → follow-up applied. Handoff:
  `docs/COH-008-HANDOFF-2026-09-06.md`.
  Both High findings were the same error twice — trusting a value because it is
  hard to forge without checking the rules pin it. `firestore.rules` validates a
  create's `type` but never inspects the document id, so a member can create a
  rule-valid `type:'task'` document at `mnt_victim` and reciprocate against the
  real `task_victim` (H1); the same assumption applied to targets, where a
  constructed `mnt_`/`task_` path was treated as evidence of the target's kind
  (H2). Both now fail closed on shapes the current rules permit; the rules were
  deliberately NOT tightened as part of this task.
  `npm run test:handlers` 62/62, `npm run lint` 0 errors, `npm run build` clean —
  **none reproduced by Codex, which cannot bind the emulator ports.** The
  transactional wrapper is verified by inspection: an executed emulator race was
  attempted and removed (pessimistic locking turns it into a deadlock that passes
  for the wrong reason), and Codex accepted that reasoning.
- Original status, kept for the record: **Ready to implement — no separate plan review.** The design is
  already reviewed: **plan amendment A18** in
  `docs/COH-007-TASK-ARCHIVING-PLAN-2026-09-03.md` is the normative spec, and it
  survived two Codex passes (raised as H1, hardened by N1, confirmed complete by
  `codex/coh-007-plan-confirmation` at `876645d`, which called the five-row
  direction map complete). Codex has already written the adversarial cases.
  Writing a fresh plan document would re-derive reviewed content. **Codex reviews
  the implementation instead**, per DEC-2026-011.
- Owner: Claude · Reviewer: Codex
- Authorized by: **DEC-2026-017** (Accepted). Blocks COH-007's additive gate.
- Why now, independent of archiving: **three of the four backlink cleanup paths
  are broken in production today.** Deleting a ticket or job linked to a private
  task is denied because the actor cannot read the task; a regular member
  deleting their own linked task cannot clear the job's backref because
  `jobListings` update is admin/manager-only (`firestore.rules:354`). All are
  fire-and-forget, so every failure is silent.
- Scope: two `onDocumentDeleted` triggers — `churches/{churchId}/workItems/{docId}`
  and `churches/{churchId}/jobListings/{docId}` — each routing on the trusted
  source discriminator and clearing only a reciprocal backlink, in a transaction.
  The A18 direction map is exhaustive; anything else is a no-op.
- **Not** in scope: removing the four client cleanups
  (`useFirestore.js:758`, `:852`, `:1276`, `:1342`). A18 requires they stay until
  the triggers are deployed and verified; removal is a later gate. Also out of
  scope: the reservation-to-task direction, recorded in DEC-2026-017 as a
  pre-existing asymmetry.
- **Implementation decision not settled by A18 — recorded here rather than
  discovered in review:** A18 requires transient failures to reject so Eventarc
  retries, which means enabling `retry` (available in the installed
  firebase-functions 7.2.5). With it on, a *permanently* failing invocation
  retries for up to **7 days** (the figure Firebase prints at deploy; an earlier
  note here said 24 hours and was wrong). The handler must therefore classify errors and
  throw only on transient ones (`UNAVAILABLE`, `DEADLINE_EXCEEDED`, `ABORTED`,
  `INTERNAL`, `RESOURCE_EXHAUSTED`), returning normally on permanent ones after a
  Sentry capture. Idempotency is what makes retry safe: the reciprocal check
  makes a second delivery a no-op.
- Verification: handler tests via `npm run test:handlers`, integrating Codex's
  written cases — forged-link negative, reciprocal positive with double delivery,
  concurrent relink, cross-tenant, and the `task_x`/`mnt_x` collision. Note the
  repo has no existing Firestore-trigger test; the harness pattern is `.run()`
  on the exported handler, as `scheduledSends.test.mjs` does.
- **Requires owner authorization to deploy** (Cloud Functions), per DEC-2026-014.


### COH-007 — Completed-task archiving and archive search — ✅ COMPLETE 2026-09-07

- Status: **ADDITIVE GATE (3 of 4) DEPLOYED AND VERIFIED IN PRODUCTION
  2026-09-07.** Rules + indexes are live on `church-inventory-9615c`; probes
  26/26. Receipt: `docs/COH-007-ADDITIVE-GATE-DEPLOY-RECEIPT-2026-09-07.md`.
  **The gate is fully shipped:** rules + indexes, the Vercel web deploy of
  `main` at `e5ed2ec` (Archived tab, `canSeeTask` canonical-uid fix,
  `insightTasks`, and the writers), and the Cloud Functions deploy of
  `archiveCompletedTasks` + `monitorScheduledJobs`, scoped with `--only` so the
  gen-2 `allUsers` invoker hazard could not touch the HTTP functions. **No
  production task data was written or changed** — the archiver is live but
  writing nothing (`ARCHIVER_WRITES_ENABLED = false`), the two fields are inert,
  and no reader filters on them. Rollback is one rules redeploy.
  **First production dry run: completed, 1308 ms, no error, `dryRun: true`,
  `examined: 0`.** That zero is not a null result — it empirically confirms
  Codex's Q2 correction: the eligibility query filters `archived == false` and no
  pre-existing document carries the field, so a pre-backfill run is vacuous BY
  CONSTRUCTION. It also means the A3 null-ordering question is still unmeasured
  and belongs to the backfill gate, where the independent `completedAt == null`
  baseline can be compared by document id.
  Codex "approved with follow-up" 2026-09-06 after four passes; the one
  follow-up (an audit-trail citation typo) is closed. Branch
  `claude/coh-007-additive-gate` from `main` at `6dbc6c6`. Trail: implementation
  `a7d490d` → `e4230c3` → `d62e92b` → handoff `5d2ac1b` → **Codex review
  `1a89784`** (`docs/COH-007-ADDITIVE-GATE-REVIEW-2026-09-06.md`, two High /
  three Medium / no Critical, **changes requested**) → fixes `94ee913` →
  **Codex re-review `96aa947`**
  (`docs/COH-007-ADDITIVE-GATE-REREVIEW-2026-09-06.md`, **changes requested**;
  original H1/M1/M2/M3 **CLOSED**, one new High + one Medium, both on the H2
  fix) → fixes `f562c7d` → **Codex confirmation `ccb8600`**
  (`docs/COH-007-ADDITIVE-GATE-CONFIRMATION-2026-09-06.md`, **changes
  requested**; one High + one Medium, again on the H2 lineage, and **no
  regression anywhere else**) → fixes `4a98171` → SHA correction `f6a2e20` →
  **Codex final `f8975d7`**
  (`docs/COH-007-ADDITIVE-GATE-FINAL-2026-09-06.md`, **APPROVED WITH
  FOLLOW-UP**) → follow-up closed.
  **The re-review's High is the first review's H2 in a narrower window, and the
  distinction is worth keeping:** my fix captured the active baseline when the
  four archive reads *settled*, so an arm could snapshot without `x`, the worker
  archive `x` so the live listeners dropped it, and the read settle with `x` in
  neither half and never recorded — the predicate cannot detect an id its caller
  never supplies. The baseline now covers the **interval** rather than the
  instant. Its Medium: staleness watched every board row, so deleting an old
  Backlog task with no date in either metric window flipped the presentation to
  "out of date" while both figures were byte-for-byte unchanged — a drip of
  false warnings that teaches people to ignore the real one. Now narrowed to
  tasks that actually contribute to the figures.
  Codex explicitly approved the three-shape rules model and the create
  tightening, confirming no supported client generation writes only one archive
  field.
  Handoff: `docs/COH-007-ADDITIVE-GATE-HANDOFF-2026-09-06.md`.
  **Both High findings were the same mistake in two places: a state that could
  not be classified was treated as the permissive one.** **H1** — the archive
  discriminator asked only `archived == true`, so a malformed or half-written
  pair read as active and stayed commentable and permanently DELETABLE; content
  updates were already denied, which is what disguised it. The rules now
  recognise exactly three shapes (absent / active / frozen) and anything else
  permits no write at all, reads never withheld — and create was tightened to
  both-or-neither, because the fix would otherwise have left a half-written
  document locked on arrival to its own creator. **H2** — a task archived after
  the Insights one-shot read falls out of both halves of the join while the
  label still claims a complete history; live-wins precedence cannot reach that
  direction, only noticing it can, so the load records the active set at settle
  time and a torn history stops using the complete presentation.
  Mediums: `Date.parse` normalizes calendar overflow (Feb 30 would have archived
  as a valid completion); transaction-callback retries overcounted the daily
  heartbeat; an archived task's comment-listener error rendered as "No comments
  yet".
  **Codex also corrected a claim of mine** (Q2): the production dry run cannot
  re-measure A3's null-ordering question, because a zero malformed count cannot
  distinguish "production excludes nulls" from "there were none to find". It
  needs an independent `completedAt == null` baseline compared by document id —
  and since no production document carries `archived` until the backfill runs,
  that measurement belongs to the **backfill gate**, not the next dry run.
  Q1 (pin the final-ruleset sentinel as an executable test) is scheduled as the
  **reader gate's first commit**, per the review's verdict.
  **No reader changed shape** — the four task arms now come from one shared
  builder called with `archived: null`, so the board asks exactly the questions
  it asked yesterday, and `archived: false` is a one-line change at the reader
  gate. Ships: both task writers, the transitional ruleset, nine indexes, the
  archive reader and Tasks → Archived view, `insightTasks`, and
  `archiveCompletedTasks` **as a dry run** (`ARCHIVER_WRITES_ENABLED = false`),
  registered on the scheduled-job monitor.
  Two live defects fixed on the way past, neither needing archiving to be a
  defect: `canSeeTask()` now reads the canonical uid arrays (a task with a stale
  object array was hidden **on the active board** from someone the rules
  authorize), and a linked task absent from the active store is no longer
  described as deleted.
  **The A3 measurement contradicted the plan.** Executed with Codex's exact
  fixture, `completedAt <= '<iso cutoff>'` returns neither the null-valued nor
  the missing-field document — so the skip-malformed guard is defensive, not
  load-bearing, and its counter is expected to be zero for nulls. The guard ships
  either way, as A3 requires. **Emulator evidence only**; the first production
  dry run re-measures it and is the authority.
  **Every finding across all three passes has landed on the same feature — the
  Insights history join — and each pass found the previous fix correct but
  scoped one step too narrowly:** the predicate was right but its baseline was
  captured too late; the baseline then covered the interval but the shared slot
  could be detached by a superseded load; the watched set was narrowed to the
  board, then to the figures, and finally to each figure's own date floor. The
  rules, archiver and archive reader have drawn no finding since the first pass.
  `npm run test:rules` 104/104, `test:handlers` 73/73, `test:unit` 165/165,
  `lint` 0 errors, `build` clean. Codex independently ran `test:unit`, `lint` and
  `build` in its clone; it **cannot bind the emulator ports**, so **no rules or
  handler result is reproduced by a second party**. **Not run:** `test:e2e` (its cases cannot fire
  before the reader/automation gates and the rules are undeployed) and the
  production index/query probes (the gate's own acceptance step — needs the
  owner's authorization to deploy rules + indexes).
- **Deploy verification, 2026-09-07.** Indexes were read back and diffed against
  `firestore.indexes.json` rather than trusted: 1 workItems composite before, 10
  after, **0 declared-but-missing** — the 2026-05 silent-skip did not recur, and
  the equality-first field order recorded as an assumption is now settled by
  probe. The client-SDK probe (`scripts/verify-coh007-additive-gate.mjs`) passed
  26/26: four archived arms, four bounded arms, the collection-group scan
  (`permission-denied`, NOT `failed-precondition` — the index is present and the
  rules deny a client), A10's completedAt-absent task returned by the active arm
  and excluded from the bounded one, A13's stale-client legacy task fully
  editable and commentable, and six direct-client attacks on the freeze all
  denied.
  **The residual risk was the transitional ruleset, and it was measured rather
  than argued** (`scripts/audit-coh007-archive-shape.mjs`): all **134** production
  work items — 92 task, 42 maintenance — carry NEITHER archive field, the legacy
  shape the rules leave fully usable. Zero malformed, zero already-archived.
  **One false alarm worth remembering:** a building index returns
  `failed-precondition`, the same code as a missing one, and `gcloud` reported
  every index READY while queries still rejected for about a minute afterwards.
  The message text is the only discriminator; the probe now names it. Mistaking
  it for a missing index is how a healthy deploy gets rolled back.
- **BACKFILL GATE DONE 2026-09-07 — 92 tasks written, 0 skipped, 0 malformed, 0
  outstanding.** Receipt: `docs/COH-007-BACKFILL-GATE-RECEIPT-2026-09-07.md`.
  Script `scripts/backfill-task-archive.cjs`; rollback manifest at
  `~/apps/coh007-migration/manifest-2026-09-07.jsonl` (conditional and
  transactional — it refuses any document a person has edited since, and exits
  non-zero rather than reporting a clean rollback). Coverage checked twice by
  different tools: `--verify --baseline 92` at 0 outstanding, and the
  additive-gate shape audit independently at 92 active / 42 maintenance absent /
  0 malformed. Rollback stops being safe once the reader gate ships — after
  cutover, undoing it is a forward migration.
  **A3 IS NOW MEASURED, and the hypothesis stays refuted.** This was the first
  moment it was answerable: before the backfill the `archived == false` filter
  matched nothing, so any result was vacuous. Baseline 2 explicit-null documents,
  **0 of 2** appear in the range query — a real answer rather than an absence of
  one, which is exactly what Codex's Q2 correction demanded. Production excludes
  explicit nulls, matching the emulator. The skip guard stays defensive, its null
  counter expected to stay zero, and it ships regardless.
  **The number the automation gate needs: 35 eligible.** With the pair present
  the archiver's dry run examines real documents for the first time — 35 of 49
  Complete tasks are older than six weeks, `malformed: 0`, still writing nothing.
  Re-check it immediately before the flip rather than assuming it holds.
  **One correction of my own, applied in three places:** I had written that the
  reader gate needs the shape audit's `absent` count at zero. Wrong — that
  script counts every work item, so after the backfill its `absent` total is the
  42 MAINTENANCE items, which must never carry the pair (A1). The go/no-go is
  `--verify` at 0 outstanding, which counts tasks only. As written it would have
  blocked the reader gate on a condition that must never be true.
- **READER GATE DEPLOYED AND VERIFIED 2026-09-07 — the cutover is live, 24/24
  production checks.** Receipt:
  `docs/COH-007-READER-GATE-DEPLOY-RECEIPT-2026-09-07.md`. Trail: review
  `22cf9a4` (H1/M1/L1/L2, changes requested) → fixes `936a402` → confirmation
  `c322352` (**approved with follow-up**) → L3 fixed `3f4c8d0`.
  Codex's **H1** was the sharpest finding of the whole task: my production
  oracle cited the COH-006 listener oracle in its own header and then did not
  follow it — unsubscribing on presence and opening a NEW listener for absence
  (two query states at two moments, not a live listener publishing a removal),
  and accepting cached snapshots, since `includeMetadataChanges` makes CACHE
  callbacks visible rather than making callbacks server-backed. Both fixed; the
  production run then proved the removal on one held, server-backed subscription.
  **AN ORDERING SLIP OF MINE, worth more than the incident.** The agreed order
  was rules-then-web; `main` auto-deploys to Vercel, so pushing the reader commit
  shipped the bundle FIRST — exactly the window Codex warned about. Measured the
  moment it was noticed: 92 tasks, all shaped, 0 unbackfilled; nothing came
  through, and the rules deploy closed it. **"Deploy A then B" is not a plan when
  pushing to `main` IS deploying B** — on this repo ordering must be enforced by
  what gets pushed, not by command order.
  Also removed `archiveFieldsAbsent` after the deploy warned it was unused: dead
  code in an authorization file is worth less than the warning that finds it.
  Re-tested 112/112 and re-verified 24/24 against the redeployed rules.
- **AUTOMATION GATE LIVE 2026-09-07 — COH-007 IS COMPLETE.** Receipt:
  `docs/COH-007-AUTOMATION-GATE-RECEIPT-2026-09-07.md`. First real run archived
  **35 tasks, 0 failed, 0 conflicted**, exactly the set captured beforehand at
  `~/apps/coh007-migration/pre-automation-eligible-2026-09-07.json`.
  **Threshold verified by document path, not by count:** 0 missing, 0
  unexpected, 0 without a timestamp, and the 14 Complete tasks newer than the
  cutoff all stayed on the board (oldest still-active completion 2026-08-18).
  Board 92 → 57 active; maintenance 42, untouched. Second run examined 0, so the
  job is idempotent rather than merely harmless. Reader-gate acceptance re-run
  post-flip: 24/24.
  **Not production-verified, and not to be read as if it were:** none of these
  35 tasks had comments, photos or links, so archiving's losslessness for those
  rests on the handler test, not on this run. Worth checking the first archived
  task that carries a discussion.
  Kill switch: `ARCHIVER_WRITES_ENABLED = false` + redeploy; effective next run,
  touches no data, and a handler test pins that it still works.
- **The flip was a decision, not a leap, because the job shipped inert** and ran
  daily as a dry run through two gates — so the index was proven, the heartbeat
  was on the monitor, and the owner approved a measured count rather than an
  estimate. Worth repeating for any future scheduled mutation.
- **Follow-ups, none blocking:** (1) remove the four client backlink cleanups
  once a day of clean Sentry traffic on `area:backlink-cleanup` — the last open
  item from COH-008; (2) close the losslessness property above against the first
  archived task with comments or photos; (3) DEC-2026-018's read/latency tripwire
  is recorded but not instrumented. (backup / dry run / counts / explicit approval / execute /
  independent coverage / delta; `audit-coh007-archive-shape.mjs` is the
  independent baseline, and the A3 null-ordering measurement belongs here) →
 — flip `ARCHIVER_WRITES_ENABLED` (functions) and `ARCHIVING_ENABLED` (the
  Archived view's empty-state copy), re-checking the eligible count immediately
  before the flip rather than trusting the recorded one, then a controlled
  threshold verification and a pass over archive search, detail, links, reopen,
  metrics and the heartbeat. **Currently 35 eligible**, dry run, writing nothing.
  This is the first gate whose effect users will see.
- Prior status, kept for the record: **Plan amended — awaiting Codex pre-implementation review.** The
  COH-006 dependency is **cleared** (all four gates deployed and verified
  2026-09-03, `main` at `2ced910`), so the file-overlap hold on
  `src/useFirestore.js`, `firestore.rules`, `firestore.indexes.json`, the work
  board, and `functions/index.js` is released. Still in Proposed Queue on
  purpose: promotion to Active Tasks happens when the review clears it for
  implementation, not before. **No code, rules, indexes, or deploy yet.**
- Owner request (2026-09-03, HIGH): automatically archive tasks that have been
  `Complete` for more than six weeks, and provide a way to search and view
  archived tasks.
- Owner: **Claude** (plan amendment) · Reviewer: **Codex** (pre-implementation
  review), per DEC-2026-011.
- Branch: **`claude/coh-007-plan`**, from `main` at `2ced910`. Codex's
  `origin/codex/coh-007-plan` was cut from `69e7390` (gate 3) and was never
  merged; a rebase would have collided in `docs/DECISIONS.md`, where its
  DEC-2026-016 sits at the position `main` now uses for gate 4's DEC-2026-015.
  Its three artifacts were carried onto `main` byte-identical instead
  (`bda7fe9`), then amended (**`60f9aca`** — the SHA to review). Codex's
  branch is untouched — it is behind and should reconcile itself.
- Plan: `docs/COH-007-TASK-ARCHIVING-PLAN-2026-09-03.md`, **amended 2026-09-05**
  against the final COH-006 state. Nine amendments, each marked `[A-n]` in the
  text: A1 five listeners but only four constrained (the maintenance arm must
  not take `archived == false` or the maintenance board empties) · A2 the
  concrete index set, four COLLECTION composites shared by the active and
  archived query sets plus one COLLECTION_GROUP, with the silent-skip and
  redeploy-rules hazards attached · A3 the archiver's `completedAt <= cutoff`
  range filter may also match the `null` every creation path writes, which makes
  the skip-malformed guard load-bearing — **to be measured, not assumed** · A4
  the Insights undercount anchored to `velocityData` and the 90-day tile · A5 the
  board's `canSeeTask` reads the object arrays while the queries read the uid
  arrays, a pre-existing divergence the archive inherits · A6 the open owner call
  below · A7 what the deployed gate-4 rule already gives reopen for free · A8
  reuse `backfill-task-visibility.cjs` and enable `includeMetadataChanges` on any
  new listener oracle · A9 doc lines land in the behaviour-change commit.
- **Codex pre-implementation review COMPLETE 2026-09-05 — CHANGES REQUESTED.**
  `docs/COH-007-PLAN-REVIEW-2026-09-05.md`, review branch
  `codex/coh-007-plan-review` at `28bd287`, cherry-picked to `ee4ccf1` with
  authorship intact. Four High, three Medium, three owner questions. Codex could
  not start the emulators, so **no test result in it is independently verified**.
  The four archive query arms and A1's maintenance exclusion were both approved
  as correct. Three of the four High findings land on Claude's own amendments:
  **H1** the DEC-2026-017 trigger recommendation is a confused deputy — link
  fields are unconstrained by the create rule, so a member can forge
  `linkedJobDocId`, delete their own task, and have an Admin-privileged trigger
  clear an unrelated job's backlink; the fix is a transactional reciprocal check
  against the deleted doc's BARE id, not abandoning the trigger. **H2** A5's
  "apply `canSeeTask` for consistency" would hide archived tasks Firestore
  lawfully returned, violating COH-007's own acceptance criterion. **H3** A4's
  "feed archives into `visibleTasks`" would put archived rows on the operational
  board — Insights needs a separate `insightTasks`. **H4** the additive gate has
  no legacy-state transition contract. Mediums: reopen needs an
  `affectedKeys().hasOnly(...)` allowlist preserving `nextRecurrenceCreatedAt`
  (else duplicate recurring successors); the archiver's telemetry promise cannot
  be delivered by a range query that never sees a missing field; archive read
  cost is unbounded.
- **All seven findings amended 2026-09-05 (A10–A16); every owner question is
  answered.** DEC-2026-017 **Accepted** — server-side cleanup, trigger approved
  ONLY with reciprocal transactional checks against the deleted doc's bare id;
  a blind Admin update is not an option; ships as its own task ahead of the
  additive gate and COH-007's freeze is therefore total with no allowlist.
  DEC-2026-018 **Accepted** — archive reads bounded to a **12-month** window,
  Insights bounded to its own 90 days, no search service in v1, measured basis
  134 work items across every church for the life of the app. Codex's question 1
  answered: the canonical uid arrays govern visibility, and `canSeeTask()` is
  fixed to read them (a live active-board defect). Awaiting **re-review**.
- Owner clarification 2026-09-05: **archiving changes nothing about who can
  see a task** — same visibility as before, no admin override, and the archive
  is NOT scoped to tasks the viewer is personally attached to. The four-arm
  archive query (including `team`) is confirmed, not assumed. Settled; do not
  reopen.
- **Re-review 2026-09-05 (`codex/coh-007-plan-rereview` at `4eaf923`, cherry-picked
  `6cf1f4c`): all four High and M1/M3 CLOSED; M2 partial; four new findings from
  the amendment pass.** **N1 (High)** the reciprocal trigger check is still
  exploitable without type-pinned routing — `task_x` and `mnt_x` share the bare
  id `x`, so a forged link field on the wrong source type can drive a matching
  reciprocal check against an unrelated victim; fixed by the direction map at
  **A18**. **N2 (High)** one longer index set does not serve both readers — a
  composite indexes only documents having every field, and tasks with
  `completedAt` absent would vanish from the active board; both sets kept, eight
  indexes (**A10 revised**). **N3** the 90-day query bound must start at the
  metric's boundary *date*, not the exact instant (**A19**). **N4**
  `insightTasks` needs a live-wins temporal merge contract (**A20**). M2 closed
  by **A17**. Superseded prose in DEC-2026-017 and this board corrected.
- **Confirmation pass 2026-09-05 — VERDICT: IMPLEMENTATION-READY**
  (`codex/coh-007-plan-confirmation` at `876645d`). M2 and N1–N4 all confirmed
  closed against the specific amendment text; the five-row direction map is
  complete, and the job row needs no `type` because the separate
  `jobListings/{docId}` trigger's collection path is itself the trusted
  discriminator. No contradictory normative prose remains. A17–A20 introduced no
  new error. **Nothing left to amend before implementation.**
- **Status: plan CLEARED for implementation.** Three Codex passes — review
  (`28bd287`, changes requested) → re-review (`4eaf923`, changes requested) →
  confirmation (`876645d`, implementation-ready). Twenty amendments A1–A20.
  Decisions DEC-2026-016/017/018 all Accepted. **No emulator result in any pass
  is independently verified — Codex cannot bind the emulator ports, so every
  test it wrote is a proposed case Claude must integrate and run.**
- **Next, in order:** (1) the type-pinned backlink delete-trigger task — its own
  task, ahead of COH-007, fixing three defects live in production today, and a
  Cloud Functions deploy the owner must authorize; (2) COH-007 additive gate;
  (3) backfill; (4) reader gate; (5) automation gate.
- Shape: soft `archived`/`archivedAt` flags on `workItems` (lossless, nothing
  moved or deleted), `archived == false` added to the four authorization-shaped
  active queries, an on-demand Archived Tasks view running the same four arms
  with `archived == true`, a daily `archiveCompletedTasks` scheduled function,
  and a `Reopen` path back to `Backlog`. Maintenance tickets are out of scope.
- Backlog entry: `docs/backlog.md` COH-007.

### COH-005 — Remaining core authorization policy (D-3, D-7, D-8)

- Status: Proposed
- Suggested owner: Claude
- Suggested reviewer: Codex
- Authorized by: DEC-2026-007
- Scope:
  1. **D-3 supplies** — members may adjust `quantity` only, result must stay
     >= 0; `name`, `reorderPoint`, and `location` become manager/admin-only.
     Expressible in rules; no callable needed.
  2. **D-7 certifications** — loosen the UI so managers can record every access
     type (`PeopleAccessPage.jsx:249`, `:858`, `:961`). Rules already allow it.
  3. **D-8 reservations** — approve/deny restricted to manager/admin; members may
     create and edit only their own pending requests, and cannot change another
     member's. Ordinary rule change; no callable, because approval is any
     manager rather than a per-room or per-ministry lookup.
- Not in scope: D-2 and D-5 were answered "no change." D-4/AC-07 is closed as
  intended behavior (DEC-2026-006). D-6 is still under discussion.
- Acceptance criteria: adversarial emulator coverage for each rule change,
  including that a member cannot approve their own reservation or set an
  arbitrary supply quantity; lint/build/test:rules recorded; SHA-pinned handoff.

These are candidates, not assignments. Promote one only after the current task
is reviewed and file overlap is checked.

### COH-003 — Activation checklist product specification

- Status: Proposed
- Suggested owner: Claude
- Suggested reviewer: Codex
- Scope: Product flows, adaptive steps, deep links, and analytics events; no UI
  implementation until the specification is approved.

### COH-004 — Role-aware Today / Sunday Readiness concept

- Status: Proposed
- Suggested owner: Claude
- Suggested reviewer: Codex
- Scope: Reuse the attention and occurrence engines; define role-specific jobs,
  source data, and success measures before implementation.

## Completed Tasks

### COH-002 — Implement approved core authorization changes

- Status: **Complete** (2026-08-29) — merged to `main`; **rules not yet deployed**
- Owner: Codex · Reviewer: Claude
- Implementation SHA: `47ecd6d`; handoff `75dcc8a`
- Delivered: the four authorized workstreams — active-membership enforcement
  (`get('active', true)`, failing safe for legacy profiles), People Access reads
  narrowed to manager/admin with self-only access preserved for My Compliance,
  activity-log actor and server-time pinning on the `shepherdAudit` pattern, and
  removal of the four legacy `tasks`/`maintenanceTickets` rule blocks with
  `taskTemplates` and `workItems` preserved.
- Actual file scope: `firestore.rules`, `src/useFirestore.js`, `src/App.jsx`,
  `src/pages/ActivityLogPage.jsx`, `src/pages/ItemsPage.jsx`,
  `src/pages/SuppliesPage.jsx`, `src/pages/ReservationsPage.jsx`,
  `src/pages/hubs/WorkBoard.jsx`, `scripts/setup-e2e-tenant.mjs`,
  `functions/test/rules/core-collections.test.mjs`, `docs/DATA_MODEL.md`,
  `docs/CHANGELOG.md`. `SettingsPage.jsx` was not needed — My Compliance consumes
  the scoped store arrays directly.
- Review: `docs/COH-002-REVIEW-2026-08-29.md` (changes requested — H-1 silent
  audit-row loss) then `docs/COH-002-REVIEW-ROUND2-2026-08-29.md` (approved).
  Verified by 33/33 owner tests plus 18 independent adversarial probes; every
  pre-COH-001 exposure in scope re-run as a regression check and confirmed closed.
- **Still open by owner decision:** AC-07 — any active member retains broad
  maintenance update authority pending D-4. D-2/D-3/D-5/D-6/D-7/D-8 unanswered.
- **Remaining action:** the client is deployed; `firebase deploy --only
  firestore:rules` has NOT been run, so the exposures are not yet closed in
  production. Owner-gated.

### COH-001 — Core authorization threat model

- Status: **Complete** (2026-08-29)
- Owner: Codex · Reviewer: Claude
- Final target: `981054d`; merged to `main` at `45c24e1`
- Outcome: A reviewed threat model for the core collections, an authorized
  four-workstream scope for COH-002, and ten owner decisions of which D-1, D-9,
  and D-10 are answered and D-4 is deferred.
- Record: `docs/CORE-AUTHORIZATION-THREAT-MODEL-2026-08-28.md`,
  `docs/COH-001-HANDOFF-2026-08-28.md`, `docs/COH-001-REVIEW-2026-08-28.md`,
  `docs/COH-001-REVIEW-ROUND2-2026-08-28.md`,
  `docs/COH-001-CONFIRMATION-2026-08-29.md`,
  `docs/COH-001-OWNER-DECISIONS.md`, `docs/COH-002-EXECUTION-PLAN.md`
- Review outcome: approved after two rounds. Round one raised two High findings
  (legacy rule blocks absent from the model; emulator list-denial assertions
  treated as evidence); round two raised two more (an inaccurate Storage claim in
  the executive summary, and a missing residual-risk statement created by the
  D-4 deferral). All were resolved.
- Note: the highest-severity finding, AC-01, was found by the owner and missed by
  the reviewer's independent baseline; the legacy-block and emulator findings ran
  the other way. Neither agent alone produced the complete picture.

