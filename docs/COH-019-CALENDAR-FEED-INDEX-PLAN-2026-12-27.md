# COH-019 — Calendar feed returns 500: missing `workItems.dueDate` index

Status: **Deployed 2026-12-27 (`2e0a2d2`), steps 1–6 verified.** Step 7 (Google's own fetch, Sentry resolve): see the workboard. Owner: Claude.
Reviewed 2026-12-27 by Codex and Gemini: both SHIP WITH FIXES; dispositions at the end.

## Problem

`icsCalendarFeed` returns HTTP 500 for a church's full calendar feed.

Measured 2026-12-27 (read-only):

- Cloud Run logs, last 30 days: 35 completed fetches, all 500, none 200 (plus 7 http→https 302s).
  One church, first fetch 2026-12-26 15:02 UTC, polled about hourly by Google Calendar.
- The same query shape run directly against production (the E2E test church):
  `workItems.dueDate >=` fails with "requires a COLLECTION_ASC index";
  `jobListings.scheduledDate >=` and `reservations.eventDate >=` succeed.

Affected: any feed that includes `maintenance` for a church with that hub (the default URL does).
Not affected: `?room=` feeds (reservations only).

## Cause

`functions/index.js:1277` (`icsCalendarFeed`) runs
`db.collection('churches/{id}/workItems').where('dueDate', '>=', cutoff).limit(1000)`, which needs a
COLLECTION-scope index. `firestore.indexes.json` has a `fieldOverrides` entry for `workItems.dueDate`
listing only COLLECTION_GROUP ASC and DESC. An override REPLACES Firestore's automatic single-field
indexes, so the COLLECTION-scope ones were removed. The live field config matches the file exactly.
The older `tasks.dueDate` override (still live, no longer in the file) kept its COLLECTION entries.
The Firestore emulator does not enforce indexes, so no local test would have caught it.

## Fix

1. In the `workItems.dueDate` override, add COLLECTION ASCENDING and COLLECTION DESCENDING. Keep both
   COLLECTION_GROUP entries: `sendTaskDueReminders` (`functions/index.js:2276`) uses the ascending
   one. No function code changes.
2. Add a unit test that reads `firestore.indexes.json` and asserts `workItems.dueDate` has exactly
   those four scope + direction pairs (Codex wrote the case). It does not cover every override: two
   are COLLECTION_GROUP-only and correct today.
   COLLECTION DESC is not needed by this query; it restores the default that the override removed.
3. Add the rule to CLAUDE.md's index section: an override replaces the automatic indexes, so list
   the COLLECTION entries too. Also record that the CLI ignores scope when it decides whether an
   override changed (see Rollout).

## Rollout

State on 2026-12-27: repo and production composites are identical; live rules are byte-identical to
`firestore.rules`; the only override drift is the live-only `tasks.dueDate`.

What the CLI does (read in the installed firebase-tools 15.10.0, `lib/firestore/api.js`):

- `fieldMatchesSpec` compares the NUMBER of entries and their directions, not their scopes. Going from
  2 entries to 4 is seen as a change and patched. A scope change that kept the count would be skipped
  silently.
- Overrides missing from the file are deleted with `--force`, or if someone answers yes to the prompt.
  With `--non-interactive` and no `--force`, the prompt takes its default, which is no.

Steps:

1. `npm run test:unit`; commit; push. The push also triggers a Vercel build with no client change.
2. Compare live rules with `firestore.rules` again. Stop if they differ.
3. `firebase deploy --only firestore:indexes,firestore:rules --project church-inventory-9615c
   --non-interactive`. Never `--force`. Rules are included because of the standing rule to redeploy
   them after an index deploy.
4. Read the live `workItems.dueDate` config through the Firestore Admin API.
   - Entries present but not READY: they are building. Wait; do not patch.
   - Entries absent: PATCH `.../collectionGroups/workItems/fields/dueDate?updateMask=indexConfig` with
     all four entries, because PATCH replaces the whole config:
     ```json
     {"indexConfig":{"indexes":[
       {"queryScope":"COLLECTION","fields":[{"fieldPath":"dueDate","order":"ASCENDING"}]},
       {"queryScope":"COLLECTION","fields":[{"fieldPath":"dueDate","order":"DESCENDING"}]},
       {"queryScope":"COLLECTION_GROUP","fields":[{"fieldPath":"dueDate","order":"ASCENDING"}]},
       {"queryScope":"COLLECTION_GROUP","fields":[{"fieldPath":"dueDate","order":"DESCENDING"}]}]}}
     ```
   - Confirm `tasks.dueDate` is unchanged.
5. Re-run the direct query from "Problem". Retry only while the message says "currently building", and
   allow a couple of minutes after READY. A "requires an index" message after that is a failure.
   Also run the collection-group `dueDate` query that `sendTaskDueReminders` needs.
6. Fetch the subscriber's feed once. Check for 200, a complete VCALENDAR, and an event count that
   matches the source records. Never print the token or the event contents.
7. Confirm the next Google fetch logs 200, then resolve the Sentry issue.

## Rollback

Restore the two-entry override and deploy the same way (the count changes, so the CLI applies it).
The added indexes are additive and nothing depends on their absence.

## Out of scope, noted

- The query reads tasks as well as maintenance, oldest due date first, capped at 1000, then filters to
  maintenance in memory. A church with over 1000 work items due since the cutoff would silently lose
  its latest maintenance dates.
- `jobAnnouncements.repeatWeekly` and `taskTemplates.autoGenerate` overrides are also
  COLLECTION_GROUP-only. The queries found on them (`functions/index.js:4136`, `:4041`) are both
  collection-group queries, so nothing breaks.
- One failing section fails the whole feed. Keep that for now: Gemini's point is that a 200 with a
  section missing could make calendar apps drop those events, while a 500 lets them keep what they
  had. Changing it would be a separate owner decision.

## Review dispositions

| Finding | Reviewer | Outcome |
|---|---|---|
| Omitting `--force` alone does not protect `tasks.dueDate` | Both | Accepted: `--non-interactive`, plus a check afterwards |
| Push before deploying | Codex | Accepted |
| Test should pin all four entries | Both | Accepted |
| Separate "building" from "absent" before patching; include the payload | Both / Gemini | Accepted |
| A 200 does not prove the calendar has events | Gemini | Accepted: step 6 |
| Drop the rules deploy | Gemini | Declined: standing rule; step 2 guards against drift |
| Non-interactive deploys fail on the prompt | Gemini | Not so: the CLI source returns the default, no |
