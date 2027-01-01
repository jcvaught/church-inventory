# Small Groups Hub with maps: build plan (2026-12-31)

Status: **planned, not built.** Requested by the owner 2026-12-31.
This repo is public: never put group names (they are family names), people,
addresses, Planning Center list names/IDs or sign-in emails in this file, in
tests or in fixtures.

## What it is for

Show where Growth Group members live next to attendees who are in no group, so
the two users can see gaps, connect households and plan new groups. The starting
point is the combined color overlay made as a standalone map in December 2026.

## Owner decisions (2026-12-31)

- Users for now: the owner and one staff member, who already has access to this
  information. Other audiences get considered once it works.
- A Growth Group is an active group of the "Small Groups" type, except the
  committee group and the leaders group.
- Coordinates come from the U.S. Census geocoder, as in the December maps.
- No group capacity: it is not tracked.
- Meeting places rotate among members' homes.

Consequence of the last one (Claude's reading, not an owner quote): no
meeting-place layer, and "nearest group" measures to where members live.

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
  ID). Use household IDs, never a shared address. A few people have more than one
  household; decide and test that case.
- "Partially enrolled" looks at all household members, not only mapped ones.

## Phase 1: the working map

1. **Sync** (nightly, plus a refresh button): groups, memberships, attendee list,
   and the people they refer to. The group type, excluded group IDs and list ID
   live in church config, not code. A failed or partial fetch must keep the last
   good data. Show the sync time and the list's own refresh date, with a warning
   when the list is stale.
2. **Geocoding**: send the address only, never a name or ID. Cache by address,
   redo on change. Skip PO boxes and incomplete addresses. Record why each
   unmapped person is unmapped.
3. **Access**: its own access list, enforced by Firestore rules and by the refresh
   function. It must not grant Shepherd Hub access, and must not read from
   `shepherdPeople`. Store only name, household, address, coordinates, adult/child,
   membership and groups. No medical or pastoral fields.
4. **Map**: combined overlay by default, plus enrolled-only and outside-only.
   Dots, heat map, or both. Fixed color per group; orange only for people outside
   groups. People at one location share a segmented marker sized by count.
   Opens on Northern Virginia / DC; distant households do not change the zoom.
5. **Heat map**: unique people, radius in miles (default 3), its population chosen
   separately from the dots.
6. **Filters with live counts**: group, enrolled/outside, household status,
   adults/children, membership, region; reset, and fit to selection.
7. **Search and household panel**: members, their groups, enrolled and outside
   counts, status, Planning Center link.
8. **Draw a circle**: counts and the household list for that area.
9. **Summary cards** and the unmapped list.

Technical note: the site's content security policy currently allows no map tile
host, so the chosen tile provider must be added. Tile requests reveal the area
being viewed to that provider, not the households.

## Phase 2: planning tools

Nearest groups (by members' homes), areas with many unconnected households, and
possible hosts.

## Phase 3: over time

Outreach tracking, participation trends, and an anonymous heat map for presentations.

## Done when (Phase 1)

- Counts are explained against the December reference: 238 unique enrolled,
  232 of them on the attendee list, 439 outside, 34.6%, 593 mapped. Differences
  are traced to real changes, not assumed.
- Rules tests show that someone off the access list, including other admins,
  cannot read the data, and that this access does not open the Shepherd Hub.
- Checked in a real browser: clicking, filtering, drawing and touch.
- Privacy page and in-app help updated if this changes what they say.
- Security/privacy review by Codex before release.
