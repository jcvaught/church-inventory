# ChurchOpsHub Decision Log

Record durable product, security, data, and architecture decisions here. This
log complements detailed plan documents and prevents decisions from living only
in an agent conversation.

## Entry Template

### DEC-YYYY-NNN — Decision title

- Date: YYYY-MM-DD
- Status: Proposed | Accepted | Superseded
- Deciders: Owner and relevant reviewers
- Related tasks/docs: COH-NNN, links or paths
- Context: What required a decision?
- Decision: What was chosen?
- Alternatives considered: What else was evaluated?
- Consequences: Benefits, costs, limitations, migration, and rollback effects
- Follow-up: Concrete remaining actions

## Decisions

### DEC-2026-001 — Coordinate coding agents through repository artifacts

- Date: 2026-08-28
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `AGENTS.md`, `docs/AI-WORKBOARD.md`,
  `docs/AI-HANDOFF-TEMPLATE.md`
- Context: Codex and Claude may work on ChurchOpsHub concurrently, but they do
  not share chat memory and simultaneous edits in one working tree create
  conflict and ownership risk.
- Decision: Use one owner per task, separate branches/worktrees, repository-based
  instructions, written handoffs, and cross-agent review. Keep
  `docs/backlog.md` as the product backlog and use the AI workboard only for
  execution coordination.
- Alternatives considered: Both agents editing the same worktree; coordinating
  only through pasted chat messages; maintaining separate untracked task lists.
- Consequences: Coordination requires small documentation overhead, but work is
  reviewable, conflicts are visible, and decisions survive individual chats.
- Follow-up: Create isolated worktrees after the coordination documents are
  reviewed and committed.

### DEC-2026-002 — Claude may merge documentation-only changes to `main`

- Date: 2026-08-29
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `AGENTS.md`, `docs/COH-002-EXECUTION-PLAN.md`, COH-001
- Context: The product owner was acting as the manual merge and relay step for
  agent-authored documentation. During COH-001 this cost a real handoff: the D-1
  addendum (`3dda1f0`) landed 31 seconds after Codex finalized the scope
  (`981054d`) and never reached it, leaving an unsafe rule default in the
  authorized workstream.
- Decision: Claude may merge and push documentation-only changes to `main`
  without asking, gated on a verification that no code, rules, tests, or
  configuration are included. Codex is not granted this; the asymmetry is stated
  in `AGENTS.md` so it is not read as general permission.
- Alternatives considered: Keeping every merge with the product owner (the status
  quo, which produced the missed handoff); granting both agents the permission
  (doubles the surface without addressing the relay bottleneck, since Codex is
  reachable only through the owner anyway).
- Consequences: Documentation reaches `main` promptly, so the counterpart branch
  check operates on current content. Code, rules, test, and configuration merges
  and all production deploys remain owner-gated, so the blast radius of the grant
  is limited to prose. Risk accepted: a mistaken documentation merge is
  revertible and cannot alter application behavior.
- Follow-up: Ownership in `docs/COH-002-EXECUTION-PLAN.md` updated accordingly.
  COH-002's own merge is a code merge and is explicitly NOT covered.

### DEC-2026-003 — Reviewers may verify in a temporary detached worktree

- Date: 2026-08-29
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `AGENTS.md`, `docs/AI-PROTOCOL-NOTES-2026-08-28.md` §2.2,
  COH-002
- Context: `AGENTS.md` forbids editing another agent's branch or worktree, which
  read strictly would prevent a reviewer from executing the code under review.
  COH-001 was analysis, so review by reading plus external probes was sufficient.
  COH-002 changes `firestore.rules`, `src/useFirestore.js`, and
  `src/pages/SettingsPage.jsx`; its client changes cannot be verified without a
  working tree.
- Decision: A reviewer may create a temporary detached worktree at the handoff
  SHA, run tests there, and remove it. Never pushed, never committed to, never
  the counterpart's branch.
- Alternatives considered: Review by reading only (leaves the client changes
  unverified, and those are the ones that break the app for every member if
  wrong); reviewing rules via `git show` into an external harness (works for
  rules, covers neither the client changes nor the owner's own test file).
- Consequences: Security review can assert real behavior rather than intent. The
  reviewer's pre-COH-001 baseline probes become a regression suite — cases that
  previously passed as exposures must now fail. No additional write access is
  granted anywhere.
- Follow-up: None. Closes protocol §2.2.

### DEC-2026-004 — Claude may hand off directly to Codex after a completed review

- Date: 2026-08-29
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `AGENTS.md`, COH-002
- Context: The product owner was the transport for every agent-to-agent message.
  The Codex CLI supports non-interactive invocation (`codex exec`), so the
  review-to-rework handoff can be made directly. Three levels were considered:
  direct one-directional invocation, a polling loop, and a git-ref daemon.
- Decision: Adopt the first only. Claude may invoke `codex exec` to hand off a
  completed, committed review. The message must be derivable from the committed
  artifact, may not carry an unrecorded owner decision or any production
  authorization, and is limited to one invocation per review with no polling.
  Claude reports the exact command and message to the owner in the same turn.
- Alternatives considered: A polling loop or watcher daemon — rejected for now.
  The relay was never the bottleneck; owner decisions were. Removing the human
  from the loop entirely would leave two agents iterating unsupervised on the
  authorization rules of a live production application, and agreement between two
  similarly-trained agents is weaker evidence of correctness than it appears.
- Consequences: Mechanical rework handoffs stop waiting on the owner. Decisions
  and anything reaching production still stop at the owner, matching the line
  drawn by DEC-2026-002 and DEC-2026-003. Risk accepted: an incorrect handoff
  message wastes Codex effort, which is visible and recoverable because every
  message is reported and every artifact is committed.
- Follow-up: Revisit if the one-invocation limit proves too tight in practice.
  Do not extend to polling without an explicit new decision.

### DEC-2026-005 — Keep the activity-log `performedByName` pin; remove the client divergence point

- Date: 2026-08-29
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `docs/COH-002-REVIEW-2026-08-29.md` (H-1), COH-002
- Context: COH-002 pins `performedByName` to `userData().get('name','')`, but the
  four consuming pages send `userProfile?.name || "Unknown"`. Profiles without a
  name have every audit write silently denied, and
  `scripts/setup-e2e-tenant.mjs` creates the three E2E accounts with no `name`,
  breaking `e2e/authenticated/crud.spec.js:14`.
- Decision: Keep the pin. Fix the cause rather than the four symptoms —
  `logActivity` derives the actor name itself from a single source with no
  fallback, and the pages stop computing and passing a name string. Also give the
  E2E tenant script a `name`, and add a rules probe asserting that a name-less
  profile's realistic client payload is denied.
- Alternatives considered: Dropping the pin and relying on the `performedBy` uid
  pin alone. Rejected — every UI surface displays `performedByName`, not the uid,
  so an unpinned name lets a member write a row with a correct uid and a
  misleading display name that no reader would catch. That half-reopens AC-03,
  trading a narrow fixable failure for a permanent invisible one. Patching the
  four call sites without the refactor was also rejected: it closes today's
  trigger but leaves the class, and any future call site reintroduces a silent
  failure.
- Consequences: The audit row's display name is guaranteed to match the user
  document at write time, and there is no per-page string left to drift. The pin
  stays consistent with the existing `jobSwapRequests` precedent, so the rules
  file keeps one pattern.
- Follow-up: The stale-session case remains open and accepted —
  `useAuth.js:110` loads `userProfile` with a one-shot `getDoc`, so a name
  changed out of band breaks that session's audit writes until re-login. No UI
  path triggers it; document rather than build for it.

### DEC-2026-006 — Member-editable maintenance work is intended behavior; AC-07 is accepted, not deferred

- Date: 2026-08-29
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: COH-001 AC-07, D-4, `docs/COH-001-OWNER-DECISIONS.md`
- Context: The COH-001 threat model rated AC-07 High — any church member can
  change a maintenance work item's status, cost, assignment, completion
  chronology, and recurrence. D-4 was recorded as "deferred pending usage
  evidence," which framed it as an unanswered question.
- Decision: It is not a question. Any active member updating maintenance work is
  the intended product behavior and will not change. D-4 is closed, not
  deferred. The `assigneeUids` migration it implied is cancelled, and no
  follow-up task is needed.
- Alternatives considered: Restricting updates to assignees or manager/admin —
  rejected. In a single congregation the people doing the work are volunteers,
  and requiring elevated roles to close a ticket would break the actual
  workflow the hub exists to serve.
- Consequences: AC-07 stays open at the rules layer permanently and by
  intention. COH-002's pinning of `createdBy`, `taskNumber`, and `createdAt`
  remains, so identity and numbering are still protected — only operational
  fields are member-writable. Any future threat model should list this as
  accepted rather than re-raising it.
- Follow-up: None.

### DEC-2026-007 — Remaining core authorization policy answers

- Date: 2026-08-29
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `docs/COH-001-OWNER-DECISIONS.md` D-2/D-3/D-5/D-7/D-8,
  `docs/CORE-AUTHORIZATION-THREAT-MODEL-2026-08-28.md`
- Context: Five of the six policy questions left open after COH-002.
- Decisions:
  - **D-2 — Managers keep delete on inventory.** No change. Restricting deletion
    to admins would bottleneck every removal on the single admin; the reviewer's
    recommendation of admin-only delete is rejected on that ground.
  - **D-3 — Supply changes become add/subtract.** Ordinary members may adjust
    quantity but not assign an arbitrary value, and may not edit identity fields
    (name, reorder point, location). Manager/admin unrestricted.
  - **D-5 — Private tasks stay private.** No change; admins still cannot read
    another member's private task. Confirms the existing deliberate behavior.
  - **D-7 — Managers may record every access type, certifications included.**
    The rules already permit this; the *UI* is the stricter layer and should be
    loosened to match (`PeopleAccessPage.jsx:249`, `:858`, `:961` currently gate
    certification on `isAdmin`). The reviewer's recommendation to tighten rules
    to the UI is inverted by this decision.
  - **D-8 — Managers approve reservations.** Approve/deny becomes a
    manager/admin action at the rules layer. Members may create and edit their
    own pending requests but cannot approve them or alter another member's.
- Consequences: D-2 and D-5 need no work. D-3, D-7, and D-8 define a follow-up
  implementation task. Notably D-8 is far cheaper than the threat model assumed:
  because approval is *any* manager rather than a per-ministry or per-room
  lookup, it is an ordinary rule change and needs no callable function.
- Open: D-6 (task "Shared" visibility) remains under discussion.
- Follow-up: COH-005 proposed on the workboard.

### DEC-2026-008 — "Shared" task visibility must be genuinely enforced

- Date: 2026-08-29
- Status: Accepted (implementation blocked on an open question — see below)
- Deciders: Product owner
- Related tasks/docs: COH-001 D-6 / AC-10
- Decision: A task set to `visibility: 'shared'` must be readable only by the
  people the creator specifies (plus the creator and assignees). Disclosure-only
  options were rejected; the feature should do what it says.
- Why this is not a rule change (**CORRECTED twice** — see DEC-2026-009 and its
  2026-08-31 addendum): the original premise, that Firestore rejects an
  unconstrained list query containing unreadable documents, is not what happens
  here. Nor is the first correction's broad claim that Firestore generally
  returns unreadable documents — Firebase documents queries as all-or-nothing.
  What is measured is specific to this rule's disjunctive, content-dependent
  predicate: the unconstrained query is admitted and its documents delivered,
  while a `get` and a constraint-targeted query are both denied. `src/useFirestore.js:250` subscribes to the
  whole `workItems` collection with no `where` clause, so enforcing per-document
  visibility requires restructuring how the client queries work items, not just
  editing `firestore.rules`. Storage also changes: `sharedWith` is
  `[{uid, name}]`, and rules cannot search inside an object array — a plain uid
  array is required, with a migration for existing tasks.
- Open question raised by this analysis: the same constraint already applies to
  `visibility: 'private'`, which IS rule-enforced today against the same
  unfiltered listener. Whether that is currently failing in production is
  unverified — and cannot be verified by the test suite, because the Firestore
  emulator fails open on list queries. See the COH-006 note on the workboard.
- Follow-up: verify the private-task/listener interaction against production
  before scoping COH-006.

### DEC-2026-009 — Private task visibility is not enforced on list queries in production

- Date: 2026-08-30
- Status: Accepted (finding recorded; remediation not yet scoped)
- Deciders: Product owner directed the verification; reviewer measured it
- Related tasks/docs: COH-001 AC-10, DEC-2026-008, `src/useFirestore.js:250`

**Measured against production** (`church-inventory-9615c`, `e2e-test-church`
tenant, two real accounts, Playwright + client SDK):

| Operation as a non-creator | Result |
|---|---|
| `getDoc` of another member's private task | **DENIED** |
| Unfiltered `getDocs` of `workItems` | **ALLOWED — private doc returned** |
| `getDocs` with `where('visibility','==','private')` | **DENIED** |
| Cross-tenant `getDocs` | **DENIED** |

- Finding: an unconstrained list over `workItems` returns another member's
  `visibility:'private'` task. `src/useFirestore.js:250` performs exactly that
  query, so every member's client receives every private task in their church
  and only the UI hides them. Private tasks are UI-only privacy, the same as
  `shared`.
- The tenant boundary is intact — cross-church reads remain denied. Exposure is
  within a single congregation.
- Not introduced by COH-002; the `workItems` read rule is unchanged by it.
- Contradicts `CLAUDE.md` ("visibility … no admin override — truly private") and
  the Help Center's description of Private. Both should be corrected to match
  reality until this is fixed.
- Why no test caught it: the rules emulator fails open on list queries, and
  production also returns the documents rather than erroring, so neither
  `test:rules` nor any single-document probe can see it. Only a two-account
  production list query exposes it. The product owner directed that test after
  the reviewer's static reasoning produced a confident but wrong prediction that
  the query would be rejected.
- Remediation direction (not yet scoped): the client must issue constrained
  queries the rules can prove safe — e.g. separate subscriptions for team items,
  own items, and shared-with-me items — or the data must be partitioned so
  unreadable documents are not in the queried collection. This applies equally
  to DEC-2026-008's shared-visibility work; both are the same problem.

#### DEC-2026-009 addendum (2026-08-31) — re-verified under adversarial review, and the mechanism claim narrowed

Codex reviewed the finding and accepted the leak while rejecting the general
claim about Firestore, correctly noting that Firebase documents queries as
all-or-nothing. It also identified real methodology gaps: the first probe used
`getDocs` rather than a server-forced read, never asserted
`snapshot.metadata.fromCache`, shared one Firebase app and Firestore instance
across sign-ins, did not assert the two UIDs were distinct and non-null, and
characterised `getDocs` when the application uses `onSnapshot`.

The probe was rebuilt to close every one of those and re-run against production:

| Operation as member-b vs member-a's private task | Result |
|---|---|
| `getDocFromServer` | DENIED (`permission-denied`) |
| `getDocsFromServer`, unconstrained | **ALLOWED — 1 doc, `fromCache=false`, probe INCLUDED** |
| `getDocsFromServer` with `where('visibility','==','private')` | DENIED |
| `onSnapshot`, unconstrained — the real code path | **DELIVERED — probe INCLUDED** |
| Cross-tenant `getDocsFromServer` | DENIED |

UIDs asserted distinct and non-null; a dedicated Firebase app per run; the
server-forced read reported `fromCache=false`. **The leak is confirmed and the
cache explanation is eliminated.**

**But the mechanism claim is narrowed.** This is not "Firestore returns
unreadable documents." It is specific to a disjunctive, content-dependent read
predicate (`type == 'maintenance' || !has visibility || visibility == 'team' ||
visibility == 'shared' || createdBy == uid`). The rule can be satisfied by
*some* documents in the collection, the unconstrained query is admitted on that
basis, and per-document content filtering does not then occur. Remediation
should therefore be read as "this rule shape is not safely enforceable against
an unconstrained list," not as a defect in Firestore.

Consequence for remediation: unchanged in direction. The client must issue
constrained queries whose shape the rules can prove safe, or the data must be
partitioned.

#### DEC-2026-009 second addendum (2026-08-31) — measured facts vs. mechanism hypothesis

Codex's COH-006 pre-implementation review
(`docs/COH-006-PREIMPLEMENTATION-REVIEW-2026-08-31.md`, M-4) is right that this
record still blurs two different kinds of claim. Separating them:

**Measured, in production, twice, by two independently constructed probes:**
a non-creator's unconstrained `getDocsFromServer` and `onSnapshot` over
`workItems` both deliver another member's `visibility: 'private'` task with
`fromCache=false`, while a direct `getDocFromServer` and a
`where('visibility','==','private')` query are both denied, and cross-tenant
reads are denied.

**Hypothesis, not measured:** that the cause is the disjunctive,
content-dependent shape of the read predicate. The probe never pinned the
ruleset actually deployed to `church-inventory-9615c` at the time it ran, and
this repository separately records that the COH-002 rules on `main` have not
been deployed. The explanation above is therefore inference from the rule text
in the repository, not a verified account of the deployed rule.

This changes neither the severity of the disclosure nor the remediation
direction — constrained queries are required under either explanation. It does
mean COH-006 must not treat the mechanism as established: verify the deployed
ruleset before relying on the causal story, and do not generalise this to other
collections without measuring them.

### DEC-2026-010 — COH-006 review dispositions and the interim visibility filter

- Date: 2026-08-31
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: COH-006, DEC-2026-008, DEC-2026-009,
  `docs/COH-006-PREIMPLEMENTATION-REVIEW-2026-08-31.md`

Codex reviewed the COH-006 plan before implementing it and returned "plan
changes required." All seven findings were verified against the code and all
seven were accepted. Three needed an owner decision:

1. **Comment exposure (H-2) is in scope for COH-006.** `firestore.rules`
   currently lets any active member read and create comments under every
   `workItems` document regardless of the parent task's visibility, so fixing
   only the task read rule would leave private task *discussion* readable.
   COH-006 gates comment access on authorization to the parent work item.
   Rejected alternative: ship COH-006 without it and document the residual —
   rejected because "private" would still not mean private.

2. **The interim exposure (M-3) is filtered now, not left until COH-006.**
   The unfiltered `tasks` store also feeds Global Search (`GlobalSearch.jsx`),
   Event Day (`EventDayPage.jsx`), the attention panel, and CSV/ICS export, none
   of which had a visibility predicate — only the Work board filtered its own
   list. `canSeeTask()` now lives in `src/utils/taskVisibility.js` and is applied
   at the store boundary in `useFirestore.js`. **This is not authorization** —
   the documents still reach the browser — and it is removed at COH-006's reader
   cutover so the constrained queries are the single enforcement path.

3. **The known-failing production spec (M-2) is skipped, not left red.**
   `e2e/authenticated/private-visibility-listener.spec.js` asserts the desired
   behaviour and therefore fails by design, in the default `authenticated`
   project. A permanently red suite hides real regressions, so it carries
   `test.skip` plus a note naming DEC-2026-009 and COH-006. COH-006 rewrites the
   spec (review finding M-1: every error is stringified and a listener timeout
   leaves the leak flag false, so infrastructure failure can pass green) and
   removes the skip.

**Additional finding recorded here (C-1), found while verifying the review and
not present in it.** `gatherAttentionSignals` (`functions/index.js`) reads the
entire `workItems` collection with the Admin SDK and passes overdue task titles
into the weekly attention digest (`functions/lib/attention.js` `buildDigestSignals`
→ `examples`), which is emailed to church admins and sent to the Claude API.
Cloud Functions bypass Firestore rules, so COH-006's rules and client work do not
close this path. It is opt-in per church (`config/settings.attentionDigestEnabled`),
so live exposure may currently be zero, but the promise is the same one. COH-006
excludes private and shared tasks from the digest; the digest is one payload for
all admins, so per-recipient filtering does not apply.

### DEC-2026-011 — Claude implements, Codex reviews

- Date: 2026-08-31
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `AGENTS.md` (Agent Coordination, Direct handoff to Codex),
  `docs/AI-WORKBOARD.md`, COH-006

**Decision.** The standing division of labour between the two agents is
inverted. Claude is the implementation owner; Codex is the reviewer. Codex
reviews the plan before implementation begins and reviews the implementation
before it reaches the product owner. Individual workboard entries may still
assign otherwise, but this is the default, and COH-006 is reassigned to Claude
under it.

**Why.** Two reasons, one about capability and one about evidence.

1. Codex's non-interactive entry point (`codex exec`) defaults to a read-only
   sandbox. When it was handed COH-006 to implement on 2026-08-31 it accepted
   the plan, then stopped: it could not fast-forward its own branch, let alone
   write code. `-s workspace-write` fixes the invocation, but the episode makes
   the asymmetry plain — Claude runs continuously in a worktree with write
   access, the emulators, the Firebase CLI, and the deploy practice the product
   owner has already established, and Codex does not.
2. The review pass is where Codex has been most valuable. Its COH-006
   pre-implementation review produced seven findings, all of which survived
   verification against the code, including two the implementation plan would
   otherwise have shipped without: a self-grant path through the update rule and
   comment exposure under private tasks. Spending that capability on review of
   every plan is a better use of it than alternating implementation ownership.

**What does not change.** The reviewer still does not modify the
implementation. Consequential decisions still go in this file. Handoffs still
use `docs/AI-HANDOFF-TEMPLATE.md`. Codex still has no deploy, migration, or
production-data authorization. The direct-handoff grant remains Claude-only and
one-directional; its budget becomes one invocation per handoff, which under this
decision is normally twice per task rather than once.

**Residual risk, recorded deliberately.** One agent now writes nearly all the
code, so a blind spot in Claude's implementation is caught only by review, not by
a second implementer's independent approach. Reviews must therefore be run
against real behaviour — the reviewer verification worktree, the emulators, the
tests — rather than by reading the diff.

### DEC-2026-012 — Anyone who can see a task may share it further

- Date: 2026-08-31
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: COH-006, DEC-2026-008, DEC-2026-010,
  `docs/COH-006-PLAN-REVIEW-ROUND2-2026-08-31.md` (M-1)

**Decision.** Once `assigneeUids` and `sharedWithUids` become authoritative for
authorization, any person already authorized on a task — the creator, an
assignee, a selected recipient, or any member of a `team` task — may add other
people to it. Access widening is not restricted to the creator.

**Why this needed a decision.** Codex's round-2 review observed that requiring
the caller to be authorized on the *pre-update* document closes the outsider
self-grant (an unrelated member cannot write their own uid in), but leaves a
softer case open: someone already inside the task can bring in someone else.
DEC-2026-008 described shared readers as "the people the creator specifies,"
which reads as creator-controlled. The owner chose the collaborative reading
instead: a task you can see is a task you can pass on.

**What this costs, recorded deliberately.** "Shared with Dennis" is not a
guarantee that only Dennis sees it — Dennis may add someone else, and the
activity log is the only record that it happened. The alternative (creator plus
admins/managers control sharing and assignment on private and shared tasks) was
considered and rejected as too rigid for how a small church staff actually
works. This does not weaken the boundary the leak was about: a member who cannot
already see a task still cannot grant themselves access, because authorization
is decided from the pre-update document.

**Consequences for implementation.**
- The update rule keeps the pre-state authorization check. It does not
  additionally pin `assigneeUids`/`sharedWithUids` to their `[{uid,name}]`
  sources.
- The uid arrays, not the object arrays, are canonical for authorization. A
  write that changes one without the other is a client bug, not a rules
  violation; `useFirestore` derives both centrally so no client path can do it.
- Adversarial rules tests must cover an outsider, an existing recipient, an
  assignee, a creator, and a team member separately — not one "can update" case.
- The Help Centre must say plainly that anyone who can see a private or shared
  task can add other people to it — **published at gate 4, not before**. The
  sentence went in at gate 1 and was withdrawn: the UI exposes the sharing
  controls only to the creator and admins/managers, and the transitional update
  rule still refuses a private assignee's write, so it described a capability
  that did not yet exist (gate-1 review M-1). If that wording is to say the
  activity log records a widening, `updateTask` must log the person added; today
  it writes a generic `update_task` event.


#### DEC-2026-011 addendum (2026-08-31) — review every stage, not just twice per task

The original decision set the direct-handoff budget at one invocation per
handoff, "normally twice per task." The product owner lifted that ceiling the
same day: **send Codex every stage** — plan, implementation, re-review after
findings are applied, a migration script before it runs, and each gate of a
multi-gate rollout.

The evidence for it is in this task. Codex's first review found a self-grant path
through the update rule and comment exposure under private tasks. Its round-2
review found that the gate-3 client would have been denied by the rules left live
until gate 4. Its gate-1 review found that the shared-with-me listener was not
rule-compatible at all and that the composite index this plan said was
unnecessary is in fact required. None of those would have surfaced from a single
review at the end.

The anti-loop constraints are unchanged and are the reason this stays a tool
rather than an autonomous loop: one invocation per stage, no polling, no
scheduled invocation, no re-invoking to chase an answer, and every message
reported to the product owner in the turn it is sent.

### DEC-2026-013 — Enforce the task create shape early, rather than freezing writes

- Date: 2026-08-31
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: COH-006, `docs/COH-006-GATE2-REVIEW-2026-08-31.md` (H-2)

**The problem.** The backfill's coverage scan walks churches in sequence, so a
browser tab running a pre-COH-006 bundle can create a task with no uid
projections in a church the scan has already passed — and the run still reports
"safe to proceed". A write immediately after the last snapshot has the same
effect. Running the scan "immediately before" the reader cutover narrows that
race; it does not close it. The result would be a task the constrained readers
cannot deliver to the people it was shared with or assigned to.

**Decision.** Move the task **create-shape rule** — normalised `visibility` plus
both uid projections as lists — from gate 4 into gate 1, deployed before the
final backfill scan. The alternative, an enforced write freeze across the final
backfill, verification, the reader cutover, and the create-rule deploy, was
rejected: it needs a scheduled window, an announcement, and actual enforcement,
which is a lot of ceremony for a small church staff.

**The cost, accepted deliberately.** A tab still running an old bundle has its
task creates denied until it reloads. The plan already accepted that behaviour at
gate 4 — choosing it over silently creating documents the new readers cannot
deliver — so this only starts it earlier. In practice the exposure is small: the
app polls `/version.json` every five minutes and on tab focus and shows an update
banner, so live tabs are prompted well before the backfill runs. Deploy order
within gate 1 still puts the client before the rules, so a freshly loaded tab is
never denied.

**What this does not fix.** It closes the create race only. A stale tab can still
*update* a task's assignees or sharing without moving the projections, since the
update rule does not enforce the shape. That write leaves the object arrays and
the uid arrays disagreeing until the next write from a current client. The
gate-3 delta scan will catch it if it happens before cutover; after cutover the
canonical uid arrays simply lag. Recorded rather than solved.

### DEC-2026-014 — Claude deploys; the owner approves execution

- Date: 2026-09-02
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `AGENTS.md` (Safety and Production Boundaries, Definition
  of Done), `docs/AI-WORKBOARD.md`

**The contradiction.** `AGENTS.md` said, in one place, that Claude "follows the
product owner's established operational practice … which includes running
Firebase deploys; it does not need per-deploy approval," and in another that
"every production deploy [remains] the product owner's decision." Claude
followed the more restrictive line without flagging the conflict, and then wrote
"the four gates are the owner's to trigger" into the COH-006 entry, hardening its
own caution into something that looked like a project rule. The owner noticed and
asked why deployment was their task.

**Decision.** Claude merges to `main` — which deploys the client via Vercel — and
runs `firestore:rules`, `firestore:indexes`, and functions deploys, verifying
project targeting first. The owner approves **execution**: running a migration or
any script that mutates production data, plus anything touching billing, Stripe,
Twilio, Brevo, or Planning Center. Codex does none of it.

**The line, stated plainly.** Deploying code is Claude's. Changing data is the
owner's. A rules deploy that alters what users can read is still a deploy; a
backfill that rewrites every task document is not.

**Note for future sessions.** Where this file and `AGENTS.md` disagree, say so
rather than silently picking the safer reading — the safer reading is not free,
and here it stalled a finished gate for a day.

#### COH-006 migration record (2026-09-02)

Gate 1 deployed and gate 2 executed against `church-inventory-9615c`.

| Step | Result |
|---|---|
| Independent baseline (aggregation count, `type == 'task'`) | 90 |
| Dry run | 90 tasks, 90 needing projections, 0 needing visibility normalisation |
| Backup | `~/apps/coh006-migration/backup-20260902-091731.json`, 90 rows |
| Execute | 90 applied, 0 skipped; manifest `manifest-20260902-091731.json` |
| Verify `--baseline 90` | 0 outstanding |
| Spot check | 0 projection mismatches against `assignees` / `sharedWith` |

No task needed `visibility` normalisation — every existing task already carried a
value, so the legacy-missing-field case the plan anticipated did not exist in
this data.

Visibility distribution afterwards: **80 shared, 6 private, 4 team.** Worth
stating plainly, because it sets the stakes for gate 4: `shared` is still
readable by any member of the church under the transitional rule, so the large
majority of this congregation's tasks remain exposed until the restrictive read
rule lands. Gate 3 alone stops delivering them to clients; gate 4 is what makes
that an authorization boundary rather than a client-side choice.

Seventeen `shared` tasks have no recipients at all. Gate 3's shared listener will
stop delivering those to non-creators, which changes nothing on screen — the UI
predicate already hid them — but is worth knowing before reading the diff in
delivered document counts.

### DEC-2026-015 — COH-006 gate 4: what the restrictive rules do and do not close

- Date: 2026-09-03
- Status: Accepted
- Deciders: Product owner (implementation); reviewer findings from
  `docs/COH-006-GATE4-REVIEW-2026-09-03.md`

**Closed.** Task visibility is a server-enforced authorization boundary.
`canSeeWorkItem()` is the single predicate for the read rule, for update's
pre-state authorization, and for comment gating. The arm that admitted any member
to `visibility == 'shared'` is gone — it was why 80 of the 90 tasks in the live
church were readable by everyone with an SDK. Comments inherit their parent's
visibility. There is no admin override anywhere.

**A measurement worth keeping.** Membership is tested with
`.hasAny([request.auth.uid])`, not `request.auth.uid in field` guarded by
`is list`. The guarded form is *rejected for `array-contains` list queries*: with
it, the assigned and shared listeners the deployed client runs are denied
outright; without it they are admitted. Found by running the client's five query
shapes against the rules rather than by reading them, and it would have broken
the live board on deploy. `hasAny` preserves the protection the guard existed for,
because rules `in` also tests map keys and `hasAny` on a map fails closed.

**Residual 1 — best-effort backlink cleanup, newly narrowed.** Deleting a
maintenance ticket or a job clears the corresponding backlink on a linked task via
a direct update outside `updateTask`. An admin can legitimately delete a linked
ticket without being the task's creator, assignee, or recipient. Under the
transitional rule that cleanup succeeded on a `shared` task; under the final rule
it is denied, and the client swallows the rejection, leaving a stale backlink.
The denial is correct — an actor who cannot read a task must not write it — and a
role override would reopen the boundary. Private tasks already had this
limitation; gate 4 extends it to shared. A rules test asserts the denial so the
behaviour is pinned rather than discovered later. Fixing it properly needs an
authorized server operation, which is a separate task.

**Residual 2 — comment attribution.** `authorId`, `authorName`, `createdAt` and
`updatedAt` on comments remain unpinned, so an authorized member can still forge
attribution on a comment they create. Parent gating does not address this, and
adding attribution integrity is a policy decision the owner has not made. Not
fixed, and must not be described as fixed.

### DEC-2026-016 — Archive completed tasks after six weeks

- Date: 2026-09-03
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: COH-007,
  `docs/COH-007-TASK-ARCHIVING-PLAN-2026-09-03.md`, `docs/backlog.md`

**Decision.** Treat completed-task archiving as a high-priority COH backlog
item. Tasks that have remained complete for more than six weeks should be
archived, and the Tasks Hub must provide a way to search and view archived
tasks.

**Implementation boundary.** This decision sets the retention period and the
required user capability. The proposed technical design is recorded in the
COH-007 plan and still receives the normal Claude implementation/Codex review
cycle. COH-007 must follow COH-006 because both change the task reader and its
authorization-sensitive query shapes.

### DEC-2026-017 — Whether an archived task's backlinks stay writable

- Date: 2026-09-05
- Status: **Accepted 2026-09-05 — option 3, with mandatory reciprocal checks**
- Deciders: Product owner
- Related tasks/docs: COH-007,
  `docs/COH-007-TASK-ARCHIVING-PLAN-2026-09-03.md` (amendment A6),
  DEC-2026-015 (residual 1)

**In plain language.** Some tasks have a maintenance ticket or a job attached to
them. When somebody deletes that ticket or job, the app reaches back to the task
and removes the now-dead link, so the task doesn't keep showing a button that
goes nowhere.

That reach-back is blocked in several situations, and when it's blocked nothing
warns anybody — the link just quietly goes bad. **Three of those situations are
happening in production today**, independently of archiving:

- An admin deletes a maintenance ticket attached to somebody's private task. The
  admin can't see that task, so the cleanup is refused.
- Same for deleting a job attached to a private task.
- A regular member deletes their own task that was linked to a job. Members
  aren't allowed to edit jobs at all, so the job keeps pointing at a task that no
  longer exists.

Archiving would add a fourth: once a task is frozen, the cleanup is refused even
for people who *can* see it. Since every task eventually archives, this one would
become the common case rather than an edge case.

**Decision (2026-09-05): fix it properly, on the server.** My first write-up
priced the proper fix as a big job and steered toward a cheap patch. That was
wrong — I priced the wrong design. It needs a **delete trigger**: a small piece
of server code that runs automatically after a ticket, job, or task is deleted
and tidies up the leftover link.

**Superseded claim, kept visible on purpose.** That first write-up also said the
trigger raises no new permission question because the deletion was already
checked. **That is false**, and review findings H1 and N1 are why: the *deletion*
was checked, the *cleanup write to the other document* was not. The trigger is
approved only with the safeguards below. Nothing in this entry authorises a
trigger that clears a link without them.

This repository already runs this exact kind of trigger (`sendWelcomeEmail`,
`notifyAdminsOfNewMember`), on a library version that supports the delete
variant, so it is a known pattern here rather than a new one.

What it gets us:

- All four broken cases are fixed, including the three that are broken right now.
- Archived tasks can stay **completely** frozen. No exception, no special-case
  rule to remember later. The promise stays simple and true.
- The fragile client-side cleanup code that swallows its own failures can be
  deleted rather than patched.

**Suggested sequencing.** Do this as its own small task *before* COH-007's rules
work, not folded into it. It stands on its own, it fixes live bugs, and it can
ship immediately instead of waiting behind COH-007's review cycle. COH-007 then
inherits a clean total freeze.

**The cheaper options, kept on the record.** Option 1 — allow archived tasks to
have dead links removed, a two-field exception in the rules. Cheap, but it leaves
the three live bugs unfixed and adds an exception to maintain. Option 2 — freeze
totally and let archived tasks carry dead links, hiding them in the UI. Cheapest
in rules, but it stores data we know is wrong, and the UI still has to cope with
dead links anyway, because links have *already* gone bad in production. Neither
removes the need for the server fix; they only delay it.

---

*The rest of this entry is the precise version, for the implementing and
reviewing agents.*

**Context.** COH-006 gate 4 recorded a residual: deleting a linked maintenance
ticket or job clears the corresponding backlink on a task through a direct update
outside `updateTask`, and that write is denied when the actor cannot read the
task, leaving a stale backlink. `deleteTask` clears `linkedSetupTaskDocId` on a
linked reservation the same way.

COH-007 proposes that an archived task's content is read-only until reopen. That
extends the denial to a case the residual does not cover: an actor who **can**
read the task would also be blocked, purely because the task is archived. The
result is a dangling pointer to a deleted ticket, job, or reservation on an
archived task — which the archive's linked-task affordance then has to render as
neither `archived` nor `missing` but broken.

**Exactly what is affected (measured 2026-09-05).** Three call sites write to a
task document from outside `updateTask`, and between them they touch **two**
fields:

| Site | Operation | Field written |
|---|---|---|
| `src/useFirestore.js:758` | `deleteTicket` | `linkedTicketDocId: null` |
| `src/useFirestore.js:1276` | `deleteJobListing` | `linkedJobDocId: null` |
| `src/useFirestore.js:1342` | `clearLinkedTaskBackRefs` (job-series delete) | `linkedJobDocId: null` |

All three are fire-and-forget — two `.catch(() => {})`, one
`Promise.allSettled` — so a rules denial is swallowed silently and surfaces only
later, as a chip pointing at a document that no longer exists. The job-series
case is not hypothetical: the same stale chip was found and fixed once already
(audit 2026-05-12, Data #1; the fix is the comment above `clearLinkedTaskBackRefs`).

`linkedReservationDocId` and `linkedItemDocId` are **not** affected: no delete
path clears them on the task. Deleting a reservation leaves the task's pointer
dangling today, and `ReservationsPage.jsx:218` resolves the other direction out
of the live `tasks` array, which archiving will empty for old tasks. That is a
pre-existing asymmetry worth its own backlog line; it is not COH-007's to fix and
must not be bundled into this decision.

**The fourth broken case, measured 2026-09-05.** `deleteTask`
(`src/useFirestore.js:852`) clears `linkedTaskDocId` on a linked job listing, but
`firestore.rules:354` requires `isChurchAdminOrManager` for any `jobListings`
update. A regular member deleting their own linked task is therefore denied, and
the `.catch(() => {})` swallows it. This is broken in production now and has
nothing to do with archiving.

**Trigger shape (superseded in part — the "no new authorization surface"
sentence below is WRONG; see H1/N1 and the Decision above, which govern).**
`onDocumentDeleted` is exported by
`firebase-functions` 7.2.5 (verified against
`functions/node_modules/firebase-functions/lib/v2/providers/firestore.js`), and
`functions/index.js:3` already imports the v2 Firestore providers for
`onDocumentCreated`. Triggers run with Admin SDK privileges after the delete has
been authorized by rules, so they introduce no new authorization surface and
cannot disclose task content — they null one link field. Two paths cover every
case: a trigger on `churches/{churchId}/workItems/{docId}` (clears the backlink
on a linked job, ticket, or reservation when a task or ticket is deleted) and one
on `churches/{churchId}/jobListings/{docId}` (clears `linkedJobDocId` on a linked
task). No recursion risk: the trigger's writes are updates, and only deletes
fire it. Scope for that task also includes removing the four fire-and-forget
client cleanups at `useFirestore.js:758`, `:852`, `:1276`, `:1342`.

**Decision.** Option 3, the server-side fix, **with the safety requirement Codex
raised in review finding H1**. Claude's original framing — that a delete trigger
adds no new permission question because the delete was already authorized — is
wrong about the *target* write. No rule constrains link fields on create, so a
member can create a task naming any job, delete it, and have an Admin-privileged
trigger clear a backlink on a job they cannot touch. The trigger is approved only
with: a transaction that clears solely when the target's backlink reciprocates
the deleted document's **bare** id; bare-id-only inputs constructed beneath the
event's own church; missing target and already-null treated as successful no-ops;
transient failures rejected so Eventarc retries; and the existing client cleanup
retained until the triggers are verified, then removed in a later gate. A blind
post-delete Admin update is **not** an available option.

Consequence: COH-007's archive freeze is total, with no backlink allowlist. This
ships as its own task ahead of COH-007's additive gate, because it fixes three
production defects on its own.

**The cheaper options, not taken.**

1. **Carve the two fields out of the archived write-lock.**
   `linkedTicketDocId` and `linkedJobDocId` stay writable on an archived task by
   an actor who passes `canSeeWorkItem`. Cost: the lock is no longer "no content
   changes at all", so the rule carries an explicit two-field allowlist that must
   be kept in step if link fields are added later.
2. **Accept stale backlinks on archived tasks.** The lock stays total and the
   archive detail view degrades gracefully on a link whose target is gone. Cost:
   a known-wrong field stored on archived records, and the degradation has to be
   built and tested regardless.
3. **Move the cleanup server-side — CHOSEN, see the Decision above for the
   binding form.** A server-side clear that neither the archive lock nor
   `canSeeWorkItem` blocks.
   This is the option DEC-2026-015 itself pointed at — "fixing it properly needs
   an authorized server operation, which is a separate task" — and it is the only
   one that also closes the original residual, where an admin deleting a ticket
   linked to a task they cannot read leaves a stale pointer. Cost: materially
   more work than options 1 and 2, a new callable to authorize and monitor, and
   scope COH-007 did not ask for. Recorded because COH-007 widens the residual
   enough to change the calculus, not because it is being recommended.

**Answered 2026-09-05.** Option 3 with the mandatory safeguards. The trigger
work is its own task, implemented, reviewed, deployed and verified **before**
COH-007's additive gate; the type-pinned direction map required by re-review
finding N1 is recorded at plan amendment **A18** and is binding on it.

### DEC-2026-018 — Archive reads are bounded by time, not by downloading everything

- Date: 2026-09-05
- Status: **Accepted 2026-09-05 — 12-month default window**
- Deciders: Product owner
- Related tasks/docs: COH-007,
  `docs/COH-007-TASK-ARCHIVING-PLAN-2026-09-03.md`,
  `docs/COH-007-PLAN-REVIEW-2026-09-05.md` finding M3

**In plain language.** As written, opening Archived Tasks downloads every
archived task you're allowed to see, every time, so it can search them in the
browser. That works beautifully today and gets slower every year, forever.

**What the numbers actually say.** Measured 2026-09-05 against production:
**134 work items exist in total**, across every church, for the whole life of the
app. The COH-006 migration counted 92 tasks on 2026-08-31 and 92 again on
2026-09-03. This is a small, slow-growing dataset.

So the honest finding is that cost is *not* the problem and will not be for many
years. A busy church writing 200 tasks a year reaches roughly 2,000 archived
tasks after a decade. Downloading those is on the order of a few megabytes and a
fraction of a cent. The thing that degrades is page-open time on a phone, and it
degrades slowly.

**The part that is genuinely expensive to change later is the promise, not the
query.** If v1 says "search your whole archive" and year four forces "search the
last year", that is a visible downgrade to something people have learned to
rely on. Saying "the last 12 months, and here's how to search further back" from
day one is honest at every size and never has to be walked back.

**Decision (recommended).** Three parts, all cheap now and awkward to retrofit:

1. **Insights must never load the whole archive.** Its metrics only span 90
   days, so its archive query is bounded by `completedAt` within that window.
   This is correct at any archive size, forever, and there is no reason to build
   it any other way.
2. **The archive view is time-windowed by default** — newest first, a bounded
   page per authorization arm, with the window stated on screen and an explicit
   control to search further back. Search covers the loaded window and the UI
   says so, so the promise stays true as the archive grows.
3. **No tokenized search field and no search service in v1.** Defer both.
   **Amended 2026-09-10 — see the amendment below; the original wording named a
   "recorded latency/read budget" that was never recorded and could not be.**

**Cost of doing this now.** Close to nothing. The four composite indexes already
required by amendment A2 simply gain `completedAt` as their trailing ordered
field. The queries gain one range constraint. Only the archive UI's window
control and its copy are genuinely new.

**Window: 12 months** (owner, 2026-09-05). Longer would not change the
architecture; it only shifts how often anyone reaches for the widen control.

**Explicitly rejected.** Downloading full history with no bound (works now,
quietly worsens forever, and forces a promise change later). Silent pagination
with unchanged search copy (tells people they searched everything when they did
not — the failure Codex flagged as making "I searched and it wasn't there"
untrustworthy). Moving archives to a second collection (breaks comment
subcollections, task numbers, and links, for a storage problem that does not
exist at this scale). A per-church denormalized archive index (cannot honour
per-user private and shared visibility without a fan-out write, and would put a
second authorization projection alongside DEC-2026-012's).

#### Amendment 2026-09-10 — the deferral condition is demand-based, not a metric

- Status: **Accepted 2026-09-10** (owner)
- Supersedes: part 3's "recorded latency/read budget" wording above.

**What changed and why.** Part 3 deferred richer archive search behind a
condition that nothing measured, and nothing ever did. A tripwire whose sensor
was never built is a deferral with no end date — it reads like diligence and
functions as an open loop. Rather than build the sensor, the condition itself is
replaced with one a person can evaluate without instrumentation.

**The condition is now:** revisit archive search when churches actually reach
the end of the 12-month window and say so, or when archive volume grows by a
meaningful order of magnitude. **At six churches and 134 lifetime work items
(measured 2026-09-05), user complaints are an adequate sensor** and cost
nothing. The owner does not review product analytics, so telemetry added for
this purpose would have gone unread — an event nobody reads is worse than no
event, because it costs a code path and implies a monitoring that does not
exist.

**Two measurement traps found while scoping the instrumentation that is now NOT
being built.** Recorded so the same design is not re-proposed later:

1. **A count of returned archive items is not a count of reads.**
   `loadArchivedTasks` (`src/useFirestore.js:889`) issues several authorization
   query arms and merges them, so one task can cost several billed reads while
   appearing once in the result. It also returns `failures[]`, so a
   partially-denied load looks fast and small — i.e. healthy — when it is
   neither.
2. **PostHog is lazy-loaded after first paint** (`src/main.jsx:67`), so
   client-side telemetry on an early archive open can miss the very event it
   exists to catch.

**Unchanged:** the 12-month default window, the on-screen window copy, the
explicit widen control, and every rejection listed above. This amendment governs
only *when we would reconsider*, not what shipped.

### DEC-2026-019 — Where new code goes: cohesion and testability, never line count

- Date: 2026-09-10
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: Codex application review 2026-08-28; `AGENTS.md`
  ("Where new code goes"); `docs/AI-HANDOFF-TEMPLATE.md`
- Context: The 2026-08-28 review flagged three concentration points
  (`functions/index.js`, `src/useFirestore.js`, `src/App.jsx`). No rule was ever
  decided, so there was no answer to "where does this new function go?" beyond
  "wherever the last one went."

**The framing that was rejected first.** The initial proposal was a file-size
policy — a line-count threshold plus a periodic review. Two arguments for it
collapsed under review and are recorded here so they are not revived:

- **Deploy blast radius.** Splitting `functions/index.js` does **not** narrow
  deploys. Firebase deploys by exported function name; `--only functions:<name>`
  already works with all ~46 exports in one file, and this repo relies on that
  (COH-007's scoped deploy avoided the gen-2 `allUsers` invoker hazard exactly
  this way).
- **Cold start.** A one-line re-export manifest does not help either: an eager
  `require()` loads the handler and its dependency graph precisely as before. A
  manifest is not a lazy-loading strategy.

**What survives as a real cost.** Handler tests load the entire function
entrypoint and depend on test-only global seams — `_setClock`
(`functions/index.js:137`), `_setBacklinkHook`, `_setArchiverHook` (`:3844`).
**Each new seam is evidence that the file's shape is imposing a testability
cost**, and unlike the two arguments above it is directly observable by counting
seams.

**Decisions:**

1. **Placement is decided by cohesion and independent testability, never by line
   count.** Put a new function in its own handler module when it forms a
   cohesive, independently testable area **and** can consume shared
   infrastructure without duplication or circular imports. `index.js` stays
   registration and bootstrap. **Do not split solely for size.**
2. **Asymmetric default.** Apply the *stronger* default to `src/useFirestore.js`
   — a new domain's subscriptions and lifecycle open a hook in `src/hooks/`,
   where precedent already exists. `functions/index.js` gets the conditional
   rule in (1): not exempt forever, not forced now, because new handlers
   routinely need infrastructure still private to that file (Sentry setup,
   `wrapCall`, mail helpers, secrets, timezone helpers, initialized Firebase
   services). Forcing a module before that infrastructure is shareable produces
   duplication or circular imports, which is worse than a long file.
3. **Decompose only where you are already working.** A task that substantially
   touches an area may lift that area into a module as a **separate,
   behavior-preserving commit placed before the feature commit**. Never bundled
   with a behavior change; never as its own justification.
4. **Evaluate placement at the plan review that already happens**, using
   structural questions rather than a threshold: does this introduce a new
   domain or an independently testable handler; does it require another
   test-only seam in a central file; does it add another subscription/loading
   lifecycle to the global store; has this area caused a branch conflict or
   forced task serialization; would extracting reduce dependencies or merely
   relocate lines? Churn may be recorded for diagnosis. **It is not a gate.**

- Consequences: No refactor is authorized by this decision and none is
  scheduled. It governs the margin — where the *next* piece of code lands.
  `docs/AI-HANDOFF-TEMPLATE.md` gains one question so the decision rides on
  process already in use rather than a new ritual.
- **Explicitly rejected:** a big-bang decomposition; a hard line-count limit or
  lint rule (it would fire mid-task and be suppressed, teaching everyone to
  ignore it); a recurring "measure the files" review (no owner, no outcome, no
  enforcement point — it gets skipped exactly when a large task makes it
  inconvenient, which is the same failure mode as DEC-2026-018's unmeasured
  tripwire); and splitting `src/pages/hubs/WorkBoard.jsx`, which is large
  *because* it absorbed `MaintenancePage.jsx` in the Phase-4 engine dedup — a
  consolidation that fixed a real class of drift bug.
- **`src/App.jsx` is deferred, but not because it is fine.** Its growth is slow
  (787 → 1,081 lines Apr–Sep 2026), and rev 1 of the plan wrongly treated that
  as proof it is not a concentration problem. The original concern was
  coordination and coupling, not size. Deferring is reasonable; the honest
  justification is that coupling has not yet caused a measurable problem.
- Measured baseline, `main`, 2026-09-10 — `functions/index.js` 4,443 ·
  `src/useFirestore.js` 1,730 · `src/App.jsx` 1,081 · `WorkBoard.jsx` 2,923.
  For context, `functions/lib/` already holds 8 parity-tested pure-logic modules
  (1,644 lines) and 3 of 5 files in `src/hooks/` already read Firestore
  directly: **the extraction pattern exists and is applied inconsistently — it
  is not absent.**

### DEC-2026-020 — ChurchOpsHub is an FXCC-first internal tool; other churches are upside

- Date: 2026-09-10
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: Codex application review 2026-08-28; Codex priority review
  2026-09-10; `docs/backlog.md` ("Priority order")

**Owner statement:** *"My church uses it, which is what matters; if others do
that is just a bonus."*

**Why this is a decision and not a mood.** It changes what counts as important,
and it had already been silently assumed both ways. Six tenants exist, zero pay,
FXCC is grandfathered. Prioritisation must follow from *FXCC's* exposure and
*FXCC's* workflow friction, not from conversion.

**What it demotes** (not cancels — demotes): activation-funnel instrumentation,
the new-church activation checklist, landing-page positioning, pricing
experimentation, the post-trial two-free-hubs question, and SaaS entitlement
automation. Trial/entitlement *regression coverage* stays low-but-not-zero: the
five non-FXCC tenants still exercise non-grandfathered paths, and Inventory /
Supplies must remain free. *(The "must remain free" clause was superseded by
DEC-2026-021 on 2026-09-16 and the code followed on 2026-09-17 — COH-012 A.4.
The rest of this decision stands.)*

**What it promotes.** The threat model inverts. The realistic adversary is not
an anonymous attacker across a tenant boundary but **an ordinary member or
volunteer inside FXCC**, and the data at risk is a real congregation's,
including pastoral and medical-adjacent notes. Within-tenant authority, honest
offboarding, and Shepherd Hub scoping all rise. So does anything serving weekly
church operations.

**Two guardrails, both from the 2026-09-10 review, both recorded because the
first draft of this frame got them wrong:**

1. **"Known internal users" is NOT a reason to relax security.** Cross-tenant
   isolation does not matter less — the other five tenants hold real people's
   data and payment status is irrelevant to confidentiality. The frame narrows
   *what we build*, never *who we protect*.
2. **Do not substitute feature intuition for evidence.** Dropping growth metrics
   does not license guessing what FXCC wants. Under an internal-tool frame the
   correct instrument is **asking FXCC staff**, and a feature justified only by
   product instinct ("this is obviously the highest-value view") is not
   prioritised above a *proven* exposure or a *proven* friction.

- Consequences: `docs/backlog.md` gains a "Priority order" section derived from
  this decision. Work is ranked by proven FXCC exposure first, proven FXCC
  friction second, and speculative product value last — behind asking.

### DEC-2026-021 — Flat pricing: 90 days of everything, then $5/month for everything

- Date: 2026-09-16
- Status: Accepted
- Deciders: Product owner
- Related tasks/docs: `docs/COH-012-PRICING-AND-REVIEW-DISPOSITION-PLAN-2026-09-16.md`;
  Codex application review 2026-08-28; DEC-2026-020

**The model.** Every new church gets 90 days of every feature. After 90 days it
is **$5/month or $50/year for every feature**, with **unlimited members**. There
is no free tier and no per-hub purchase.

**What it supersedes.** DEC-2026-020's guardrail *"Inventory / Supplies must
remain free"* is withdrawn. So is the same promise in `AGENTS.md:25-26`, the
pricing table in `docs/BUSINESS_MODEL.md:12-18`, and the free-tier language in
`src/components/legal/TermsBody.jsx:20,29`. **Those three are amended in the
same commit as the behavior change that makes them false, not before** — today
they still describe the running code. The rest of DEC-2026-020 stands.

**Why the free tier goes.** It exists as an acquisition wedge. Measured
2026-09-16: five non-FXCC signups, four with zero documents of any kind, one
(TrueNorth) that used supplies and stopped. **No Stripe customer has ever been
created on any tenant.** The wedge has never converted anyone, because no tenant
has ever activated. It is not earning the gating complexity it costs.

**Why the price is not expected to do anything.** No checkout session has ever
been started, so there is no evidence $15 was ever the obstacle — the problem is
activation, not conversion. $5 is a statement of what the product is (an
internal tool others may share the cost of), not a conversion lever. **Do not
justify this decision, retroactively or in any later plan, by projected
conversion.**

**At day 91 a church cannot add more.** Not full read-only. A lapsed church can
still *finish* what it started — return equipment, complete a task, close out a
reservation — but cannot *start* anything: no new items, tasks, reservations, or
**people**. Full read-only would freeze a church mid-week with equipment checked
out and no way to record its return, which reads as broken rather than expired.
Two consequences: inviting a member is "adding more" and is blocked; and the
**server-side automation must respect the same rule** — recurring-task
generation would otherwise keep creating records for a lapsed church, violating
it from the inside.

**Entitlement is enforced in the client and callables, not in Firestore rules.**
Entitlement is not a security boundary; the `churchId` tenant boundary and
within-tenant authority are, and those are unchanged. A lapsed customer writing
to *their own church's* records through the raw SDK is a billing problem, not a
breach — confirmed by adversarial review, which found no cross-tenant or
privilege-escalation path. Accepted, and recorded so it is not rediscovered as a
vulnerability. The existing rules-layer Jobs gate stays; it is simply not
extended.

**Existing tenants.** FXCC is `grandfathered: true` and unaffected. The three
trialing churches (Highland 2026-09-29, New Life 2026-10-11, Compassion
2026-12-11) keep their existing end dates — they were promised 90 days of
everything and still get exactly that. St Olaf gets the new model with no grace
window. **TrueNorth is to be grandfathered like FXCC** (owner, 2026-09-16) — it
is the only non-FXCC tenant with real data (15 supplies, last active
2026-08-24); that write is pending explicit owner approval as a production data
change under DEC-2026-014.

- Consequences: COH-012 phases A.3 (shipped 2026-09-16) through A.5. The trial
  auto-selection and `freeHubsSelected` are deleted; `hasHub` collapses to
  `grandfathered || trialing || paid` across all four implementations.

### DEC-2026-022 — Disposition of the 2026-08-28 Codex review remainder

- Date: 2026-09-16
- Status: Accepted
- Deciders: Product owner (via COH-012 plan review)
- Related tasks/docs: `docs/COH-012-PRICING-AND-REVIEW-DISPOSITION-PLAN-2026-09-16.md`

**Closed as done — "subscription / data-loading reduction."** Most of it shipped
*before* the review flagged it: activityLog capped at 100
(`src/useFirestore.js:210-218`), jobListings at 500 (`:359`), People Access
role-aware (`:404-455`), tasks scoped `archived:false` (`:310-314`). The
remainder has no data behind it — FXCC has **0 reservations** and **135
workItems** lifetime. Tripwire instead of work: revisit past ~2,000 workItems or
~500 reservations.

**Closed as accepted — "server timestamps beyond `activityLog`."** 82
`toISOString()` writes against 8 `serverTimestamp()`. The threat is a wrong or
manipulated client clock; the chronology that matters for security is the audit
trail, and it is already server-stamped (DEC-2026-005).

**Re-filed under "ask FXCC"** — request inbox, volunteer expiring links,
navigation consolidation. Plausible bets resting entirely on a guess about how
FXCC works.

**Superseded by DEC-2026-021** — the stale `$5/$7` pricing artifacts, the
two-free-hubs question, and the "centralized entitlement policy matrix." The
matrix was the right diagnosis and the wrong prescription: three-layer policy
machinery for one rules-gated hub. Deleting the divergence beats testing it.

**Kept, and raised** — a **new** FXCC-facing defect found while measuring the
above: `sendWeeklyInsightsDigest` (`functions/index.js:2308`) filters a
Timestamp field with a string, so it computes over 173 of FXCC's 213 in-window
activity rows and trends to zero coverage. COH-012 part B.

**New small item** — COH-007 gave tasks an archive arm and gave maintenance
nothing (`src/useFirestore.js:311`).

### DEC-2026-023 — The parent church document owns churchName and churchCode

- Date: 2026-09-23
- Status: Accepted
- Deciders: Owner; Claude implemented, Codex reviewed (three rounds, SHIP WITH FIXES)
- Related tasks/docs: `docs/CHANGELOG.md` 2026-09-23 entries; `docs/backlog.md`
- Context: `churchName` and `churchCode` were stored on both
  `churches/{id}` and `churches/{id}/config/main`, with reads split across the
  two and nothing keeping them in step. Settings → Change code wrote only
  `config/main` while joining resolved against the parent, so a changed code
  displayed everywhere, went into invite links, and silently failed to let
  anyone join — while the old code kept working, with no error anywhere.
- Decision: the **parent `churches/{id}` is authoritative**. Every reader,
  client and server, takes these two fields from it. `updateChurchCode` is the
  only sanctioned writer and writes both documents atomically; `updateConfig`
  strips the fields. Migration is phased: phase 1 (shipped) repoints all
  readers and keeps writing both documents; phase 2 (deferred, backlog) stops
  writing the copy and deletes it.
- Alternatives considered: (a) `config/main` as the source — rejected, the
  parent is what joining queries and the only one of the two that cannot be
  removed; (b) a mirroring trigger between the documents — rejected as moving
  parts, loops and races to defend a single-writer field; (c) a scheduled drift
  check — rejected for the same reason; (d) deleting the copies immediately —
  rejected, see Consequences.
- Consequences: the hazard is gone, since no reader consults the copy. Costs: a
  second listener per session, and `config` is now assembled from two documents
  (both states reset on a `churchId` change, or a transition could show the new
  church's config with the previous church's name). Deletion of the copies
  cannot be bundled in: already-open tabs keep listening to `config/main`, so
  removing the fields blanks the church code mid-session for anyone who does not
  reload, and no deploy ordering avoids it. Rules-level enforcement is likewise
  blocked until then — denying these fields on `config/main` would break
  `updateChurchCode`, a client writer that needs exactly that permission. A
  rules test records the current permissive behaviour so the day it changes is
  deliberate. Rollback: revert the commit; no data changed.
- Follow-up: phase 2 when no old bundle plausibly survives — stop writing the
  copies, delete them with a guarded script, then close the rules gap.

### DEC-2026-024 — Shepherd access: own church only, revoked the moment the roster changes

- Date: 2026-09-23
- Status: Accepted
- Deciders: Owner (the two scope calls); Claude implemented; Codex reviewed the plan (two rounds, REWORK → all findings closed)
- Related tasks/docs: COH-014 in `docs/AI-WORKBOARD.md`; backlog item #3; `docs/CHANGELOG.md` 2026-09-23
- Context: `isElder()` trusted the `elder` claim plus an active profile. It
  never checked the church, so the claim read `shepherdPeople` — including
  `medicalNotes` — under ANY `{churchId}`. Removing someone from
  `config/shepherdRoster` revoked nothing until `claimElderRole` ran at their
  next sign-in. John's admin arm was likewise unscoped.
- Decision (owner, 2026-09-23): **every elder sees the whole directory of their
  own church, including medical notes, and nothing of any other church.
  John's Shepherd admin access is limited to FXCC the same way — no
  cross-church exception.** Mechanism:
  - `config/shepherdAccess` — a flat list of active elders' emails (sabbatical
    included), written ONLY by the new `saveShepherdRoster` callable in the same
    transaction as the roster. Rules deny client writes to both documents.
  - Rules `isElderOf(churchId)` = claim + verified email + `isMember(churchId)`
    + email on that church's access list (a rules `get()`); a missing access doc
    denies. `isShepherdAdminOf(churchId)` = owner email + verified +
    `isMember(churchId)`.
  - Callables (`claimElderRole`, `setElderAssignment`, `exportMyShepherdNotes`,
    `refreshShepherdPeople`, `purgeElderShepherdNotes`) apply the same test, read
    fresh. No `DEFAULT_ROSTER` fallback anywhere in the access path.
- Alternatives considered: (a) keep trusting the claim and revoke it on roster
  change — rejected: a claim lives in an issued token for up to an hour and the
  person cut off will not refresh it; (b) a Firestore trigger deriving the
  access list from roster writes — rejected on Codex review: it leaves a lag
  window after removal, and trigger events can arrive out of order and
  overwrite a newer list; (c) keep John cross-church as a recorded exception —
  offered, declined by the owner; (d) Level-2 note encryption — not a scoping
  fix (see backlog #3).
- Consequences: removal (or setting an elder inactive) takes effect at commit;
  claims and refresh tokens are cleaned up afterwards, best-effort, reported in
  `cleanupFailures` and never as a failed save. A removed elder can no longer
  export their notes, so "export first" is now a hard requirement (the removal
  modal says so). Every elder-gated request costs one extra document read.
  Rollback: revert the rules deploy (the access doc is harmless to the old
  rules); the callable-side checks can revert with the functions.

### DEC-2026-025 — A comment is fixed to the person who wrote it

- Date: 2026-09-26
- Status: Accepted
- Deciders: Owner (the policy); Claude implemented; Codex reviewed adversarially (3 rules rounds + 1 post-ship round)
- Related tasks/docs: COH-015 in `docs/AI-WORKBOARD.md`; backlog item #7; `docs/CHANGELOG.md` 2026-09-26; CLAUDE.md known limitations
- Context: work-item comments stored a client-supplied `authorId`/`authorName`/
  timestamps that no rule checked, so any authorized member could post under
  another's name, and admins/managers could edit anyone's text while it kept the
  original author's name. The Shepherd care thread pinned `authorUid` on create
  only — the displayed name was unchecked and an entry could be re-attributed by
  update.
- Decision (owner, 2026-09-26): **a comment stays in the words of the person who
  wrote it.** Only the author edits (text only); admins/managers may delete any
  comment they can see but never edit one. Shepherd care-thread entries are
  elders-only, fixed to the elder who wrote them, never edited by anyone, and
  deleted only by their author. Mechanism: rules pin the author's uid, their
  profile `name` (`isOwnDisplayName`), timestamps and key sets; `users/{uid}.name`
  is client-immutable because the name pin trusts it.
- Alternatives considered: (a) keep admin edit as moderation — rejected: it lets
  an admin put words under a member's name; delete covers moderation; (b) server
  timestamps on work-item comments — rejected: mixes two types in one field (the
  activityLog lesson), so `createdAt` stays a client string made immutable;
  (c) closing self-rename by delete + re-create — not done: an account holder
  choosing their own name is inherent to signup; the uid is the identity and a
  re-created profile fires the new-member admin email.
- Consequences: admins lose the ✏️ on others' comments; no UI edits a member's
  name any more (fix by script). Rollback: revert the rules deploy — the client
  shapes are valid under both rule sets.

### DEC-2026-026 — Managers may edit every item and supply

- Date: 2026-12-24
- Status: Accepted
- Deciders: Owner
- Related tasks/docs: COH-018; `docs/COH-018-INVENTORY-HUB-PLAN-2026-12-24.md`
- Context: the app hid Edit, Duplicate and Retire from managers outside their
  `managedMinistries`, and on anything with no ministry. Managers could still add
  such records and then not edit them, and could bulk-move any item. Firestore rules
  never enforced the limit.
- Decision: managers edit, duplicate and retire every item and supply.
- Unchanged: deleting items/supplies and correcting a stock count stay admin-only in
  the app; `managedMinistries` still scopes reservation approvals.
- Consequences: a church cannot limit a manager to one ministry's equipment. No rules
  change was needed.
