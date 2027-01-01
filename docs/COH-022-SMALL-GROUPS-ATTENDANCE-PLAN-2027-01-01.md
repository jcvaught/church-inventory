# COH-022: Small Groups Hub, attendance and what changed (2027-01-01)

Builds on `docs/SMALL-GROUPS-HUB-PLAN-2026-12-31.md` (COH-021), whose access, privacy and
"nothing decides or suggests" rules all still apply. Public repo: no names, IDs or emails here.

## What the owner approved (2027-01-01)

Attendance from Planning Center, plus saved history of who joined and left, **including letting
staff sort people by when they last came**. The list opens alphabetically; sorting is the staff
member's own act. No flags, scores, colors for "low", thresholds or "needs contact" wording.

Left out, not approved: follow-up list, leader check-ins, elder summary, new-people filter.

## Measured in Planning Center (read-only, 2027-01-01)

- All 15 groups recorded attendance in the last 12 months (3 to 38 meetings each).
- `events` accepts `where[starts_at][gte]`. `attendances` has `attended` and the person.
- Each membership has `joined_at`. Nothing found there records departures, so those are visible only
  from the day we start comparing one sync with the next.
- Rate limit 100 requests per 20 seconds. A year is about 250 requests.

## Server (`smallGroups.js`, `smallGroupsSync.js`; the two function exports are unchanged)

1. **Join dates.** `assemble` adds `joined: {groupId: ISO}` to each enrolled person in the snapshot.
2. **Attendance document**, `smallGroups/attendance`:
   `{since, updatedAt, names: {personId: {first, last}}, groups: {groupId: [{id, at, total, visitors, present: [personId], guests: [personId]}]}}`.
   Past, not canceled meetings of the last 365 days. `present` is everyone marked, on today's roster or
   not (owner approved 2027-01-01); `guests` were marked as visitors. `visitors` is the leader's bare
   count, with no names. Only names are kept; the contact details Planning Center sends are dropped.
   `total: 0` means no one was marked present: Planning Center does not say whether the meeting
   did not happen or the leader recorded nothing, so the page says "none marked" and never counts it.
   - Nightly reads every meeting. "Update now" reuses stored meetings older than 45 days that have
     attendance, so it stays quick.
   - Attendance is read after the map data. If it fails, the map still publishes, the old attendance
     stays, and `status.attendance` is `false`, which the page says plainly.
3. **Changes document**, `smallGroups/changes`: `{since, entries: [...]}`. In the publish transaction,
   the new snapshot is compared with the one it replaces. Entry types: `left`, `leader_on`,
   `leader_off`, `list_on`, `list_off` (attendee list), `group_on`, `group_off`, `group_empty`. Fields: `at`, `type`,
   person ID and name, group ID and name, `joined` for a departure, `count` for a group.
   - Joins are not logged: `joined` gives them for everyone now in a group, including before today, and
     a departure carries its join date, so someone who came and went is still on record.
   - A group that starts or ends is one entry, not one per member. So is a roster that comes back empty, which could be a bad read.
   - First run with no earlier snapshot logs nothing. `since` is the earlier snapshot's time.
   - Entries older than 24 months are dropped (Claude's choice: names of people who left should not
     be kept forever).
4. Each document has the same 800 KB limit as the snapshot. Errors still carry a status code only.

## Rules

`smallGroups/attendance` and `smallGroups/changes` join the existing `get` list. Same access test, no
list, no client writes. Rules tests extended for both.

## Page

Three tabs: **Map** (as today), **Attendance**, **Changes**. The map stays mounted while hidden, so its
filters survive.

**Attendance.** Period: 3, 6 or 12 months (default 6). Adults / children / everyone.
- Groups table, alphabetical: members, last recorded meeting, meetings recorded out of meetings on the
  calendar, average present.
- Choose a group, or everyone. People table, one row per person per group: name (link to Planning Center), group, joined, last came,
  "present 4 of 9". Person, group, joined, last came and present (by share) sort; it opens by last name.
  ("Present" was first left unsortable on Claude's judgment, not the owner's; owner approved it 2027-01-01.)
- "Of 9" counts recorded meetings since the person joined, plus any they attended before that. Unrecorded
  meetings never count against anyone. Nobody counted yet reads "no recorded meetings since joining".
- For one group, **Also came**: people marked present who are not on the roster now, how they were marked,
  and the dates. Measured 2027-01-01: 29 people in a year, nearly all members at the time; visitors
  are almost always a bare count (about 165), shown per meeting.
- For one group, its meetings by date: number marked present, or "none marked", and visitors counted.
- A standing line: this is only what leaders recorded, and absence here does not say why.

**Changes.** "Since" date, default 30 days ago. Joined, left, leader changes, groups started or ended, added
to or dropped from the attendee list. States the day departures began to be tracked, and that a merged
Planning Center record can look like someone leaving and joining.

Names stay text, not `aria-label`/`title`; the whole page keeps `ph-no-capture`.
New files: `src/lib/smallGroupsAttendance.js` (pure), `src/pages/hubs/SmallGroupsAttendance.jsx`,
`src/pages/hubs/SmallGroupsChanges.jsx`.

## Release order

Functions and rules, one sync, then merge (web). Until then the live page is unaffected: it ignores
the new field and documents.

## Done when

- Unit: counting since joining, unrecorded and canceled meetings, two groups, sorting, diff of every entry type.
- Handlers: attendance failure still publishes the map and keeps old attendance; refused snapshot writes no
  changes; reuse of older meetings; expiry.
- Rules: listed person reads both; everyone else is refused.
- Live totals agree with the 2027-01-01 measurements.
- Codex reviewed this plan 2027-01-01; its findings are folded in above.
- Driven in a browser, laptop and phone width, with access removed while the tab is open.
