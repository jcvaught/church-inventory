# Small Groups Hub with maps: build plan (2026-12-31)

Status: **built on a branch as COH-021; see `docs/AI-WORKBOARD.md` for release state.** Requested by the owner 2026-12-31. Codex reviewed the plan
twice that day; both rounds of findings are folded in, the second not re-reviewed.
This repo is public: never put group names (they are family names), people,
addresses, Planning Center list names/IDs or sign-in emails in this file, in
tests or in fixtures.

## What it is for

See on a map who is in each Growth Group, who is in none, and who lives near whom. The
users decide who belongs where. Its look follows the combined color overlay made as a
standalone map in December 2026.

## Owner decisions (2026-12-31)

- Users for now: the owner and one staff member, who already has access to this
  information. Other audiences get considered once it works.
- A Growth Group is an active group of the "Small Groups" type, except the
  committee group and the leaders group.
- Coordinates come from the U.S. Census geocoder, as in the December maps.
- No group capacity: it is not tracked.
- The heat glow adds little.
- Nothing that decides anything: no matching, ranking or suggestions. Seeing the maps
  comes first.
- A list of records to fix is required.
- Meeting places rotate among members' homes.

Meeting places are therefore not on the map (Claude's reading, not an owner quote).

## Verified against live Planning Center data (read-only, 2026-12-31)

- The existing Planning Center credential also reads Groups, memberships and
  Lists. Tested with the local copy, not with the deployed secret.
- 17 groups of the type; 15 after the two exclusions, with 246 enrollments
  (December reference: 15 and 250).
- The attendee list has 671 people, matching the December reference. It last
  refreshed 2026-12-14 and auto-refresh is off. The owner is asking for it to be
  turned on.
- Of the 236 unique people in all 17 groups, 231 have an address and 234 a household.
- No coordinates appear among the Planning Center home-address fields.

## Rules for the data

- Enrolled = in any Growth Group, counted once, keeping every group they are in.
  Includes people who are not on the attendee list.
- Outside = on the attendee list and in no Growth Group.
- Participation rate = enrolled people on the attendee list / attendee list.
- Household status: no one enrolled, partially enrolled, or unknown (no household
  ID). Use household IDs, never a shared address.
- People with more than one household: every household they belong to counts them when
  deciding whether anyone is enrolled. For counts, dots and distances they belong to one
  "home" household: the one where they are the primary contact, otherwise the lowest
  household ID. They are never counted twice.
- Each person is placed at their own address, or their household primary contact's if
  they have none.
- A person with no household ID is treated as a household of one, marked "unknown".
- "Partially enrolled" looks at all household members, not only mapped ones.

## Phase 1

### 1. Sync

A nightly job plus a refresh button, as Shepherd Hub does (`functions/lib/shepherd.js`,
`syncShepherdPeople` / `refreshShepherdPeople`), in its own module. It fetches groups,
memberships, the attendee list, the people they refer to, and **every member of each of
their households**, including members on neither list (needed for partial enrollment; kept
as ID, name, adult/child and enrolled yes/no, never counted as attendees). Expand one
level only: the households of attendees and enrolled people, all pages of their members,
but not those members' other households. Any failed page fails the run. The group
type, excluded group IDs and list ID live in server-only church config, not code.

The job builds everything in memory and writes **one snapshot document** only after
every fetch succeeded, so readers never see half a sync and a failure keeps the last
good data. Estimated at roughly 900 people with short fields, well under Firestore's
1 MiB limit; measure it, fail loudly at 800 KB. Refuse to publish, even on
the first run, when groups, enrollments or attendees are zero, or when any of them falls
by more than half from the last snapshot.

Two runs: Shepherd Hub's lock expires after 15 minutes, so a slow run can overlap a new
one. Here each run takes a lock with a unique run ID, and publishes in a transaction that
checks the lock still holds its ID. A run that lost the lock discards its snapshot. Its
geocode cache writes are harmless: each is keyed by the address itself.

Paths, all under `churches/{churchId}`: `smallGroups/current` (snapshot),
`smallGroupsGeocode/{hash}` (cache), `config/smallGroupsAccess`, `config/smallGroupsSync`
(settings and lock). Nothing is written to any `shepherd*` path.

Store only: person ID, name, household ID(s), address, coordinates, adult/child,
membership, group IDs and roles. No birthdate, phone, email, medical or pastoral field.
Show the sync time and the attendee list's own refresh date, and warn when the list is
over 7 days old.

### 2. Geocoding

Census geocoder, from the server. Send the address only, never a name or ID. Cache by
a hash of the normalized address in a server-only collection; redo on change. Accept a
result only when it is a single match, or when all matches are the same point, and its
house number, street name and state agree with the record, plus its ZIP or city
(ignoring case and abbreviations such as St/Street); otherwise it goes on the list to fix as
"address unclear". Keep matches until the address changes; retry "no match" after 30
days. Cache "no match" separately from "service failed", so an outage is retried next
run and never reported as a bad address. Skip PO boxes and incomplete addresses. An outage must not block the
rest of the sync.

### 3. Access

Its own access list, `config/smallGroupsAccess`, read by both the Firestore rules and the
refresh function, requiring a verified email as Shepherd Hub does. The list and snapshot
are server-written only. This access must not open the Shepherd Hub, Shepherd Hub access
must not open this, and the code must not read `shepherdPeople`. Church admins get no
automatic access. FXCC only.

- The rule and the callable both require the FXCC church ID itself, not just membership of
  the church in the path, so an access list in another church grants nothing.
- Explicit rules: snapshot readable only through the access list, client writes denied;
  the geocode cache, access list and sync settings denied to all clients.
- The app needs its own `canSeeSmallGroups` check in both the hub picker and direct
  routing. It must not go through `userCanSeeHub`, which shows admins every hub. The
  client learns its access from a callable, and the rules are the real boundary.
- The snapshot stays in memory only. Firestore's disk cache is off today
  (`src/firebase.js`); add a test that fails if persistence is turned on, and clear the
  snapshot on sign-out.
- The page listens to the snapshot, and clears it from memory and the screen when the
  listener reports permission denied. Also recheck access when the tab regains focus and
  every 15 minutes, and clear on a denial. Test removal with the page already open.
 Phase 1 sets the list with a script; no management screen.

### 4. Matching: dropped

Dropped by the owner 2026-12-31. The map, group isolation and circle show who is near whom.

### 5. Map

- Three views of one map: everyone, in groups, outside groups.
- Group list with "mapped / total"; choosing a group shows only that group,
  with a checkbox (off by default) to add the people outside groups.
  Command/Ctrl-click selects several groups; touch screens need their own way to do it.
- A fixed color per group, stored by group ID, and its name on hover or tap. Orange only
  for people outside groups. Color is never the only way to identify a group.
- First combine households with identical coordinates into one marker, split by color and
  sized by people; selecting it lists each household separately. Then cluster those
  markers by screen distance when zoomed out. Clusters show a count, break apart on zoom,
  and never merge household records.
- Opens on Northern Virginia / DC; distant households do not change the zoom.
- Draw a circle: counts and the household list inside it.
- Search by person or household. Panel: members, groups, status, Planning Center link.
- Filters with live counts: group, household status, adults/children, membership; reset.
- No heat map in Phase 1. Revisit only if the users miss it.

### 6. The list to fix

A tab, with its count on the main screen, grouped by reason: no address, PO box,
incomplete address, address not found, address unclear, no household. Each row links to the person in
Planning Center, where the fix is made. Fixed records drop off after the next sync. People waiting
on a geocoder outage are shown apart from it.

### 7. Technical notes

- The content security policy in `vercel.json` allows no map tile host; the chosen
  provider must be added. Tile requests reveal the area being viewed to that provider.
  Check its terms and cost before choosing.
- Load the map library only when this hub opens.
- No household names, addresses or coordinates in logs, Sentry or analytics. The existing
  Planning Center client puts request URLs in its errors, and a Census URL contains the
  address, so the geocoder needs its own client whose errors carry only a status code.
  Sentry may also record outgoing requests by itself: drop breadcrumbs and spans for the
  Census host in the server Sentry setup (`functions/index.js`), and test that neither an
  error nor a breadcrumb carries a home address.

## Build order

1. Data module `functions/lib/smallGroups.js` and its tests: done 2026-12-31. A private
   local map using live data (gitignored, not deployed) is with the owner for feedback.
   It matches December: 589 people mapped, against 593.
2. Nightly sync, geocode cache, access rules and their tests.
3. The map page in the app, and the list to fix.
4. Browser check, Codex review of the code, then release.

## Later, if wanted

Outreach tracking, participation trends, and an anonymous view for presentations.

## Done when

- Counts are explained against the December reference: 238 unique enrolled, 232 of them
  on the attendee list, 439 outside, 34.6%, 593 mapped. The enrollment change from 250
  to 246 is already traced to two groups.
- Rules tests show that someone off the access list, including other admins and elders,
  cannot read the data, and that this access does not open the Shepherd Hub. They also
  cover client reads and writes of the geocode cache, access list and sync settings,
  other documents beside the snapshot, and another church's paths.
- Tests cover: two households at one address, a person in two households, a person in
  two groups, and a partly enrolled household.
- A failed fetch and an empty list leave the last good data. A geocoder outage still
  publishes, keeping cached coordinates. A run that lost its lock cannot publish.
- Checked in a real browser: clicking, filtering, drawing and touch.
- Privacy page and in-app help updated if this changes what they say.

## As built (differences from the plan above)

- The client learns its access by reading `smallGroups/access`, not from a callable.
- Addresses go to the Census batch service in the request body, so no request URL holds one.
- Background map: USGS National Map (public data, no key or fee). Esri's, used in the
  preview, appears to need a subscription.
- No clustering: dots shrink when zoomed out, as in the December map.
- No region filter: "Fit area" and zoom cover it.
- Touch: a "Pick more than one group" checkbox, and results sit directly under the map.
- Dots are not keyboard stops (there are hundreds); search reaches everyone.
- Household members on neither list are not stored or shown (Claude's choice, to hold less
  data). They still count toward "someone in the household is in a group".

Codex reviewed the code 2026-12-31 (`gpt-5.6-luna`, high): no access or privacy defect. It
raised the omission above and that the setup script prints the emails it is given; both kept.
