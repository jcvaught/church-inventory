import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  doc, setDoc, getDoc, deleteDoc, getDocs,
  collection, addDoc, updateDoc, query, orderBy, arrayUnion, where, limit, runTransaction, writeBatch, startAfter,
  serverTimestamp, Timestamp
} from 'firebase/firestore';
import { onSnapshotResilient } from './utils/resilientSnapshot.js';
import { RETRYABLE_LISTENER_CODES } from './lib/resilientListener.js';
import * as Sentry from '@sentry/react';
import { db, storage } from './firebase.js';
import { ref as stRef, deleteObject } from 'firebase/storage';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { generateRecurrenceDates } from './utils/date.js';
import { excludeTestAccounts } from './utils/testAccounts.js';
import { uidsOf } from './utils/taskVisibility.js';
import { createWorkStore } from './utils/workMerge.js';
import { taskQueryArms, mergeArchiveArms } from './utils/workQueries.js';
import { activityLaneBounds, mergeActivityLanes } from './lib/activity-lanes.js';
import { describeError } from './lib/saveError.js';
import { transitionItem, isRowForRecord, mergeHistory } from './lib/itemTransitions.js';
import { reservationCheckedOut, reservationEnded } from './lib/equipmentBooking.js';
import { useReservationStatus } from './hooks/useReservationStatus.js';
import { itemStock, wholeUnits } from './lib/itemStock.js';
import { sortByName } from './lib/inventoryView.js';
import { useSettingsLists } from './hooks/useSettingsLists.js';
import { changeStock } from './lib/supplyStock.js';

// ── Work model (unified Tasks + Maintenance) ─────────────────────────────────
// Tasks and maintenance tickets live in one `workItems` collection (a single
// doc per item, discriminated by a `type: 'task' | 'maintenance'` field). The
// hook still exposes separate `tasks` and `maintenanceTickets` arrays (split by
// `type`) so the pages are unchanged; the upcoming Work-area UI merge folds
// those two boards into one. Jobs/shifts stay their own `jobListings`
// collection (date-driven, not part of this model).
//
// The workItems doc id carries a `task_` / `mnt_` prefix, but the `_docId`
// surfaced to the app is the *bare* id with the prefix stripped — so every
// cross-collection link field (linkedTaskDocId, linkedTicketDocId,
// linkedJobDocId, …) speaks bare ids. CRUD re-applies the prefix when resolving
// a doc ref, and newly-created items get a fresh prefixed id whose bare form is
// what we surface/return for linking.
const stripWorkPrefix = (id) => id.replace(/^(?:task|mnt)_/, '');

// Activity-log writes use Firestore server timestamps so the rules can pin
// chronology to request.time. Keep the store's public shape as an ISO string so
// existing dashboards, exports, filters, and date formatting remain unchanged.
function activityDoc(d) {
  const data = d.data();
  const rawTimestamp = data.timestamp;
  return {
    _docId: d.id,
    ...data,
    timestamp: rawTimestamp?.toDate ? rawTimestamp.toDate().toISOString() : rawTimestamp,
    _timestampCursor: rawTimestamp,
  };
}

// Translate one taskQueryArms() description into Firestore constraints. The
// arms are pure data so they can be unit-asserted without the SDK; this is the
// only place that turns them into a query.
// Per-arm document cap on the bounded archive reads. Sized well above the
// measured population (134 work items across every church for the life of the
// app) so it is a runaway guard, not a silent truncation — the caller still
// states the loaded window on screen.
const ARCHIVE_ARM_LIMIT = 500;

function armConstraints(arm) {
  const c = arm.filters.map(([field, op, value]) => where(field, op, value));
  if (arm.order) c.push(orderBy(arm.order[0], arm.order[1]));
  if (arm.limit) c.push(limit(arm.limit));
  return c;
}

function taskDocRef(churchId, bareId) {
  return doc(db, 'churches', churchId, 'workItems', `task_${bareId}`);
}
function ticketDocRef(churchId, bareId) {
  return doc(db, 'churches', churchId, 'workItems', `mnt_${bareId}`);
}
// Mint a new doc ref, returning the ref to write and the bare id to surface.
function newTaskDocRef(churchId) {
  const id = doc(collection(db, 'churches', churchId, 'workItems')).id;
  return { ref: doc(db, 'churches', churchId, 'workItems', `task_${id}`), id };
}
function newTicketDocRef(churchId) {
  const id = doc(collection(db, 'churches', churchId, 'workItems')).id;
  return { ref: doc(db, 'churches', churchId, 'workItems', `mnt_${id}`), id };
}

// COH-012 A.4.4 — the day-91 rule at the write layer. App passes
// `{ canCreate, onCreateBlocked }`; every store function that STARTS something
// new (an item, a task, a reservation, a job…) asks first. Reads, updates,
// completions, comments, returns and time entries are never gated — a lapsed
// church finishes what it started (owner decision #3). Held in a ref so the
// store functions keep stable identities across subscription updates.
// This is the client half; firestore.rules gates Jobs create and the
// callables gate their own creates. Entitlement is not a security boundary.
export function useFirestore(churchId, userProfile, createGuard = null) {
  const createGuardRef = useRef(createGuard);
  createGuardRef.current = createGuard;
  const [settings, setSettings] = useState(null);
  // churchName and churchCode live on the PARENT church document as well as on
  // config/main. The parent is authoritative: it is what lookupChurchByCode
  // resolves joins against, and it is the only one of the two that cannot be
  // removed. `configMain` and `church` are merged into `config` below so every
  // existing config.churchName / config.churchCode read resolves to the parent
  // without touching 19 call sites.
  const [configMain, setConfigMain] = useState(null);
  const [church, setChurch] = useState(null);
  const [items, setItems] = useState([]);
  // True once the server has answered. `loading` also ends when a listener fails, so
  // an empty `items` alone does not mean an item is missing.
  const [itemsLoaded, setItemsLoaded] = useState(false);
  const [supplies, setSupplies] = useState([]);
  const [activityLog, setActivityLog] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [users, setUsers] = useState([]);
  const [maintenanceTickets, setMaintenanceTickets] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [bundles, setBundles] = useState([]);
  const [notificationConfig, setNotificationConfig] = useState(null);
  const [audits, setAudits] = useState([]);
  const [publicRequests, setPublicRequests] = useState([]);
  const [accessPeople, setAccessPeople] = useState([]);
  const [accessRecords, setAccessRecords] = useState([]);
  const [timeEntries, setTimeEntries] = useState([]);
  const [tasks, setTasks] = useState([]);
  // Non-null when a work-item listener has terminally failed: the task list is
  // then incomplete and must not be presented as authoritative (COH-006 gate 3).
  const [workItemsError, setWorkItemsError] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [jobListings, setJobListings] = useState([]);
  const [jobAnnouncements, setJobAnnouncements] = useState([]);
  const [taskTemplates, setTaskTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const clearError = useCallback(() => setError(null), []);
  // Returns true (and surfaces the lapsed state) when a create must not proceed.
  function createBlocked(what) {
    const g = createGuardRef.current;
    if (!g || typeof g.canCreate !== 'function' || g.canCreate()) return false;
    setError(`Your 90 days are up — subscribe to add a new ${what}.`);
    try { g.onCreateBlocked?.(what); } catch { /* presentation only */ }
    return true;
  }

  function handleErr(err, ctx = {}) {
    // Retryable listener errors (corrected 2026-10-18; the 2026-06-11 version
    // said the SDK auto-reconnects — it does not). A Firestore listener that
    // reaches its error callback has been DISCARDED by the SDK; transport
    // blips are retried internally and never get here. Every listener runs
    // through onSnapshotResilient, which resubscribes on these codes with
    // backoff and reports each drop to Sentry with the listener's label — so
    // here, on the listener path, log at warn (below captureConsole's 'error'
    // threshold) and skip captureException + setError. One shared code list
    // with the retry wrapper. `internal`/`unknown` are retryable ONLY for
    // listeners; on writes/callables they still report in full.
    if (ctx.listener && RETRYABLE_LISTENER_CODES.has(err?.code)) {
      // Wrapper reports retry vs give-up to Sentry; this line is just the console trail.
      console.warn('[ChurchOpsHub] listener dropped:', err?.code || err);
      return;
    }
    // Audit overnight 2026-05-12 / Error-resilience #1: this is the single
    // chokepoint for ~80 Firestore writes in this hook. Calling
    // captureException directly preserves the full error object so engineering
    // can see code (permission-denied / unavailable / etc.) and stack trace.
    // `ctx` is an optional `{ op, hub, silent }` — `op` names the operation
    // (e.g. 'logActivity', 'signUpForJob') so the Sentry tag is specific
    // instead of a generic 'firestore-write'; `silent: true` skips setError so
    // post-success audit-log failures don't surface a confusing toast over a
    // user action that actually succeeded.
    console.error('[ChurchOpsHub]', err);
    // Missing-index detection (2026-05-27): `firebase deploy` silently skips
    // COLLECTION-scope composite indexes declared in firestore.indexes.json,
    // so a query path can ship to prod without its index. Surface these
    // distinctly so they alert in Sentry instead of getting lost in the
    // generic firestore-write noise. The console URL Firestore embeds in the
    // message lets engineering one-click create the index.
    const isMissingIndex = err?.code === 'failed-precondition'
      && typeof err?.message === 'string'
      && err.message.includes('requires an index');
    const indexUrlMatch = isMissingIndex
      ? err.message.match(/https:\/\/console\.firebase\.google\.com\/[^\s)]+/)
      : null;
    try {
      Sentry.captureException(err, {
        level: isMissingIndex ? 'fatal' : undefined,
        tags: {
          area: 'firestore-write',
          op: ctx.op || 'unknown',
          ...(ctx.hub && { hub: ctx.hub }),
          ...(err?.code && { errorCode: err.code }),
          ...(isMissingIndex && { missingIndex: 'true' }),
        },
        extra: {
          ...(indexUrlMatch && { firestoreIndexUrl: indexUrlMatch[0] }),
        },
      });
    } catch { /* never let Sentry break the app */ }
    if (!ctx.silent) {
      setError(isMissingIndex
        ? 'This feature is temporarily unavailable while a database index finishes building. Engineering has been alerted — please try again in a few minutes.'
        : describeError(err, ctx));
    }
  }

  // Subscribe to all collections
  useEffect(() => {
    if (!churchId) return;
    const unsubs = [];
    // Tasks + maintenance come from one `workItems` subscription (split by type).
    // People Access and time-entry subscriptions are role-aware in the
    // dedicated effect below. They must not block the rest of app startup.
    const totalSubs = 18;
    // Once per listener, keyed by label: a busy collection firing twice, or an
    // error followed by a successful resubscribe, must not count as another
    // listener arriving. An error settles its slot too, so a dead listener
    // cannot hold the app on the spinner.
    const settled = new Set();
    const checkDone = (label) => {
      settled.add(label);
      if (settled.size >= totalSubs) setLoading(false);
    };

    // The two documents behind `config` arrive independently, so a church
    // transition could otherwise combine the new church's config/main with the
    // PREVIOUS church's name and code — a mixed church, which no single-document
    // read can produce. Clear both first: the transition renders empty, never
    // mixed.
    setConfigMain(null);
    setChurch(null);
    // AppShell mounts with churchId + uid already set, so this effect runs once
    // per mount. If either ever changed in place, show the spinner again. That
    // alone would NOT protect App's onboarding check, which runs in the same
    // commit and still sees the old loading=false.
    setLoading(true);
    setItemsLoaded(false);

    // Config (config/main)
    unsubs.push(onSnapshotResilient('config:main', doc(db, 'churches', churchId, 'config', 'main'), (snap) => {
      if (snap.exists()) setConfigMain(snap.data());
      checkDone('config:main');
    }, (err) => { handleErr(err, { listener: true }); checkDone('config:main'); }));

    // Church (the parent document — authoritative for churchName/churchCode).
    // Rules allow `get` here for any ACTIVE member, not just admins
    // (firestore.rules), which matters because every page reads the name.
    unsubs.push(onSnapshotResilient('church', doc(db, 'churches', churchId), (snap) => {
      if (snap.exists()) setChurch(snap.data());
      checkDone('church');
    }, (err) => { handleErr(err, { listener: true }); checkDone('church'); }));

    // Settings
    unsubs.push(onSnapshotResilient('config:settings', doc(db, 'churches', churchId, 'config', 'settings'), (snap) => {
      if (snap.exists()) setSettings(snap.data());
      checkDone('config:settings');
    }, (err) => { handleErr(err, { listener: true }); checkDone('config:settings'); }));

    // Items
    unsubs.push(onSnapshotResilient('items', collection(db, 'churches', churchId, 'items'), (snap) => {
      setItems(sortByName(snap.docs.map(d => ({ _docId: d.id, ...d.data() }))));
      if (!snap.metadata.fromCache) setItemsLoaded(true); // offline, an empty cache answers first
      checkDone('items');
    }, (err) => { handleErr(err, { listener: true }); checkDone('items'); }));

    // Supplies
    unsubs.push(onSnapshotResilient('supplies', collection(db, 'churches', churchId, 'supplies'), (snap) => {
      setSupplies(sortByName(snap.docs.map(d => ({ _docId: d.id, ...d.data() }))));
      checkDone('supplies');
    }, (err) => { handleErr(err, { listener: true }); checkDone('supplies'); }));

    // Activity Log — capped at 100 most-recent entries to avoid unbounded
    // reads as churches age. Audit overnight 2026-05-12 / Perf #1:
    // unbounded subscription was costing ~14M reads/month for a 2-year-old
    // 100-user church on app-mount alone. The page's "Load older" button
    // calls loadOlderActivityLog() below for one-shot deeper fetches.
    unsubs.push(onSnapshotResilient('activityLog',
      query(collection(db, 'churches', churchId, 'activityLog'), orderBy('timestamp', 'desc'), limit(100)),
      (snap) => {
        const logs = snap.docs.map(activityDoc);
        setActivityLog(logs);
        checkDone('activityLog');
      },
      (err) => { handleErr(err, { listener: true }); checkDone('activityLog'); }
    ));

    // Reservations
    unsubs.push(onSnapshotResilient('reservations', collection(db, 'churches', churchId, 'reservations'), (snap) => {
      setReservations(snap.docs.map(d => ({ _docId: d.id, ...d.data() })));
      checkDone('reservations');
    }, (err) => { handleErr(err, { listener: true }); checkDone('reservations'); }));

    // Vendors
    unsubs.push(onSnapshotResilient('vendors', collection(db, 'churches', churchId, 'vendors'), (snap) => {
      setVendors(snap.docs.map(d => ({ _docId: d.id, ...d.data() })));
      checkDone('vendors');
    }, (err) => { handleErr(err, { listener: true }); checkDone('vendors'); }));

    // Users — scoped to this church via query (real-time)
    unsubs.push(onSnapshotResilient('users', query(collection(db, 'users'), where('churchId', '==', churchId)), (snap) => {
      // Test/E2E accounts (@churchopshub.com) live in the prod church for the
      // E2E suite but must never surface in member lists, pickers, or seat
      // counts. Filtered at the single source so every consumer inherits it.
      setUsers(excludeTestAccounts(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
      checkDone('users');
    }, (err) => { handleErr(err, { listener: true }); checkDone('users'); }));

    // Bundles
    unsubs.push(onSnapshotResilient('bundles', collection(db, 'churches', churchId, 'bundles'), (snap) => {
      setBundles(snap.docs.map(d => ({ _docId: d.id, ...d.data() })));
      checkDone('bundles');
    }, (err) => { handleErr(err, { listener: true }); checkDone('bundles'); }));

    // Notification config
    unsubs.push(onSnapshotResilient('config:notifications', doc(db, 'churches', churchId, 'config', 'notifications'), (snap) => {
      setNotificationConfig(snap.exists() ? snap.data() : {});
      checkDone('config:notifications');
    }, (err) => { handleErr(err, { listener: true }); checkDone('config:notifications'); }));

    // Audits
    unsubs.push(onSnapshotResilient('audits', collection(db, 'churches', churchId, 'audits'), (snap) => {
      setAudits(snap.docs.map(d => ({ _docId: d.id, ...d.data() })));
      checkDone('audits');
    }, (err) => { handleErr(err, { listener: true }); checkDone('audits'); }));

    // Public Requests
    unsubs.push(onSnapshotResilient('publicRequests', query(collection(db, 'churches', churchId, 'publicRequests'), where('status', '==', 'pending')), (snap) => {
      const reqs = snap.docs.map(d => ({ _docId: d.id, ...d.data() }));
      reqs.sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
      setPublicRequests(reqs);
      checkDone('publicRequests');
    }, (err) => { handleErr(err, { listener: true }); checkDone('publicRequests'); }));

    // Work Items (unified Tasks + Maintenance) — COH-006 gate 3.
    //
    // This used to be one unconstrained listener over the whole collection, and
    // production delivered every member's private tasks over it (DEC-2026-009).
    // It is now five constrained listeners whose shapes the rules can prove safe,
    // merged into the same two arrays the app already consumed. Each query
    // matches one arm of the read rule:
    //
    //   maintenance  type == 'maintenance'                    — no visibility model
    //   team         visibility == 'team'                     — church-wide
    //   own          createdBy == uid
    //   assigned     assigneeUids array-contains uid
    //   shared       visibility == 'shared' AND sharedWithUids array-contains uid
    //
    // The shared listener needs BOTH constraints: `sharedWithUids` alone can match
    // a private task carrying a stale recipient, which the rules do not authorize
    // (gate-1 review H-1). That pairing is why it needs the composite index.
    //
    // Membership is tracked PER SOURCE rather than merged into one accumulating
    // map, so a document that drops out of its last qualifying listener — a task
    // unshared, unassigned, or made private — leaves the store instead of
    // lingering in a dedupe cache (gate-2 review). Readiness is one signal: the
    // work-items slot reports done once every listener has produced a first
    // snapshot, so the app does not render a half-populated board.
    //
    // COH-007 READER GATE: `archived: false` is now on all four task arms, so
    // archived work leaves the always-live listeners at the query layer rather
    // than being hidden in JSX. This is the line the whole feature exists for,
    // and the one with the sharpest failure mode — a task that does not carry
    // `archived` matches this filter not at all, which is why the backfill had
    // to reach zero outstanding first and why the final ruleset ships with it.
    //
    // Both readers build their arms from taskQueryArms() so the board and the
    // archive cannot drift: a drifted arm returns a different set of tasks to a
    // different screen and raises no error at all.
    //
    // The maintenance arm stays hand-built and UNCONSTRAINED (A1). Maintenance
    // documents carry no `archived` field, and an equality filter on a missing
    // field matches nothing, so adding it here would empty the maintenance board
    // for every church.
    const workRef = collection(db, 'churches', churchId, 'workItems');
    const myUid = userProfile?.uid;
    const workQueries = [
      ['maintenance', query(workRef, where('type', '==', 'maintenance'))],
      ...taskQueryArms({ uid: myUid, archived: false })
        .map(arm => [arm.key, query(workRef, ...armConstraints(arm))]),
    ];
    const workStore = createWorkStore(workQueries.map(([key]) => key));
    // Sources that have delivered at least once. A retryable drop of one of
    // these keeps its data on the board while onSnapshotResilient resubscribes;
    // fail() would blank every board + raise the incomplete banner for the
    // retry window (Codex review 2026-10-18). Before a first delivery, fail()
    // still runs so the store settles and the loading screen can end.
    const workDelivered = new Set();
    let workSettled = false;
    const publishWork = () => {
      const state = workStore.read();
      setTasks(state.tasks);
      setMaintenanceTickets(state.maintenance);
      // Consumers must be able to tell "no shared tasks" from "the shared query
      // failed" — see createWorkStore. `complete` gates presenting this as the
      // answer; the spinner ends on `settled` either way, so a dead listener
      // cannot hang the app.
      setWorkItemsError(state.complete ? null : state.error);
      if (state.settled && !workSettled) { workSettled = true; checkDone('work'); }
    };
    for (const [key, q] of workQueries) {
      unsubs.push(onSnapshotResilient(`work:${key}`, q, (snap) => {
        // `_docId` is the bare id (prefix stripped) so downstream link fields and
        // CRUD calls speak bare ids; the merge key is the real document id.
        const next = new Map();
        for (const d of snap.docs) next.set(d.id, { _docId: stripWorkPrefix(d.id), ...d.data() });
        workDelivered.add(key);
        workStore.snapshot(key, next);
        publishWork();
      }, (err, { willRetry } = {}) => {
        handleErr(err, { listener: true });
        if (willRetry && workDelivered.has(key)) return;
        workStore.fail(key, err?.code);
        publishWork();
      }));
    }

    // Rooms/Spaces
    unsubs.push(onSnapshotResilient('rooms', collection(db, 'churches', churchId, 'rooms'), (snap) => {
      const r = snap.docs.map(d => ({ _docId: d.id, ...d.data() }));
      r.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      setRooms(r);
      checkDone('rooms');
    }, (err) => { handleErr(err, { listener: true }); checkDone('rooms'); }));

    // Job Listings — capped at 500 most-recently-created to avoid unbounded
    // reads as churches age (audit 2026-05-23 perf H-3). Mirrors the
    // activityLog bound at line 89. Server-side orderBy replaces the prior
    // client-side sort. Known limitation: a church past 500 historical
    // listings will see its admin Reports tab leaderboard ("all"/"90d"
    // scopes) silently undercount signups whose parent job fell off the
    // window — same silent-drop behavior as deleted jobs. Real fix is a
    // lazy one-shot fetch in the Reports tab; queued as a follow-up.
    unsubs.push(onSnapshotResilient('jobListings',
      query(collection(db, 'churches', churchId, 'jobListings'), orderBy('createdAt', 'desc'), limit(500)),
      (snap) => {
        setJobListings(snap.docs.map(d => ({ _docId: d.id, ...d.data() })));
        checkDone('jobListings');
      },
      (err) => { handleErr(err, { listener: true }); checkDone('jobListings'); }
    ));

    // Job Announcements
    unsubs.push(onSnapshotResilient('jobAnnouncements', collection(db, 'churches', churchId, 'jobAnnouncements'), (snap) => {
      const ann = snap.docs.map(d => ({ _docId: d.id, ...d.data() }));
      ann.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setJobAnnouncements(ann);
      checkDone('jobAnnouncements');
    }, (err) => { handleErr(err, { listener: true }); checkDone('jobAnnouncements'); }));

    // Task Templates
    unsubs.push(onSnapshotResilient('taskTemplates', query(collection(db, 'churches', churchId, 'taskTemplates'), orderBy('name')), (snap) => {
      setTaskTemplates(snap.docs.map(d => ({ _docId: d.id, ...d.data() })));
      checkDone('taskTemplates');
    }, (err) => { handleErr(err, { listener: true }); checkDone('taskTemplates'); }));

    return () => unsubs.forEach(u => u());
    // userProfile.uid is a dependency now: three of the work-item listeners are
    // scoped to the signed-in user, so they have to be created once it arrives.
  }, [churchId, userProfile?.uid]);

  // People Access is manager/admin-readable, while ordinary users receive only
  // their linked tracked-person document(s) and those people's compliance
  // records for Settings → My Compliance. This effect intentionally lives
  // outside the core subscription counter so a compliance listener cannot hold
  // the whole application on its loading screen.
  useEffect(() => {
    if (!churchId || !userProfile?.uid) {
      setAccessPeople([]);
      setAccessRecords([]);
      setTimeEntries([]);
      return undefined;
    }

    const elevated = userProfile.role === 'admin' || userProfile.role === 'manager';
    const unsubs = [];

    if (elevated) {
      unsubs.push(onSnapshotResilient('accessPeople',
        query(collection(db, 'churches', churchId, 'accessPeople'), orderBy('name')),
        snap => setAccessPeople(snap.docs.map(d => ({ _docId: d.id, ...d.data() }))),
        err => handleErr(err, { listener: true, hub: 'people_access' }),
      ));
      unsubs.push(onSnapshotResilient('accessRecords',
        query(collection(db, 'churches', churchId, 'accessRecords'), orderBy('createdAt', 'desc')),
        snap => setAccessRecords(snap.docs.map(d => ({ _docId: d.id, ...d.data() }))),
        err => handleErr(err, { listener: true, hub: 'people_access' }),
      ));
      unsubs.push(onSnapshotResilient('timeEntries',
        query(collection(db, 'churches', churchId, 'timeEntries'), orderBy('date', 'desc')),
        snap => setTimeEntries(snap.docs.map(d => ({ _docId: d.id, ...d.data() }))),
        err => handleErr(err, { listener: true, hub: 'people_access' }),
      ));
    } else {
      setTimeEntries([]);
      let recordUnsubs = [];
      const recordsByPerson = new Map();
      const clearRecordSubscriptions = () => {
        recordUnsubs.forEach(unsub => unsub());
        recordUnsubs = [];
        recordsByPerson.clear();
      };
      unsubs.push(onSnapshotResilient('accessPeople:self',
        query(collection(db, 'churches', churchId, 'accessPeople'), where('userId', '==', userProfile.uid)),
        snap => {
          clearRecordSubscriptions();
          const people = snap.docs.map(d => ({ _docId: d.id, ...d.data() }));
          setAccessPeople(people);
          if (people.length === 0) {
            setAccessRecords([]);
            return;
          }
          const publishRecords = () => {
            const all = [...recordsByPerson.values()].flat();
            all.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            setAccessRecords(all);
          };
          people.forEach(person => {
            recordUnsubs.push(onSnapshotResilient('accessRecords:self',
              query(
                collection(db, 'churches', churchId, 'accessRecords'),
                where('personId', '==', person._docId),
                limit(100),
              ),
              recordSnap => {
                recordsByPerson.set(person._docId, recordSnap.docs.map(d => ({ _docId: d.id, ...d.data() })));
                publishRecords();
              },
              err => handleErr(err, { listener: true, hub: 'people_access' }),
            ));
          });
        },
        err => handleErr(err, { listener: true, hub: 'people_access' }),
      ));
      unsubs.push(clearRecordSubscriptions);
    }

    return () => unsubs.forEach(unsub => unsub());
  }, [churchId, userProfile?.role, userProfile?.uid]);

  // ── Settings ──
  const updateSettings = useCallback(async (updates) => {
    try {
      await setDoc(doc(db, 'churches', churchId, 'config', 'settings'), updates, { merge: true });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // The client's view of church configuration, drawn from two documents. The
  // parent wins for churchName/churchCode; everything else comes from
  // config/main. Kept on the `config` name so call sites need no change.
  const config = useMemo(
    () => (church
      ? { ...configMain, churchName: church.churchName, churchCode: church.churchCode }
      : configMain),
    [configMain, church],
  );

  const updateConfig = useCallback(async (updates) => {
    try {
      // churchName/churchCode are the parent's to own. Writing them here would
      // recreate the split this merge exists to close, so they are stripped
      // rather than silently honoured — use updateChurchCode, which writes both
      // documents atomically. This is a convention, not enforcement: rules still
      // permit an admin to write these fields to config/main, and cannot stop it
      // while updateChurchCode itself needs that permission. Rules-level
      // enforcement lands when the config/main copies are retired.
      const { churchName: _n, churchCode: _c, ...safe } = updates;
      if (Object.keys(safe).length === 0) return;
      await setDoc(doc(db, 'churches', churchId, 'config', 'main'), safe, { merge: true });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // The church code lives in TWO documents: config/main, which Settings and the
  // invite links read, and the parent church doc, which lookupChurchByCode
  // queries when someone joins (functions/index.js). Changing it through
  // updateConfig only wrote config/main, so the new code silently failed to
  // join while the old one kept working. Always write both, atomically.
  const updateChurchCode = useCallback(async (code) => {
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'churches', churchId), { churchCode: code }, { merge: true });
      batch.set(doc(db, 'churches', churchId, 'config', 'main'), { churchCode: code }, { merge: true });
      await batch.commit();
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Items ──
  // Every item/supply write reports whether it was saved: adds return the new
  // doc id, the rest return true; a refused, blocked or failed write returns
  // false (handleErr/createBlocked has already shown why). Callers must check
  // it before closing a form or saying "saved" (COH-018).
  const addItem = useCallback(async (item, userId, _userName) => {
    if (createBlocked('item')) return false;
    try {
      const ref = await addDoc(collection(db, 'churches', churchId, 'items'), {
        ...item,
        createdBy: userId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      await logActivity('add_item', item.itemId, userId, { description: item.description }, ref.id);
      return ref.id;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  // Stock changes read the current record in the same transaction that writes it
  // (rules in lib/itemTransitions.js). `extra` = other fields saved with the change.
  // A reservation follows its loan in the same transaction: Checked Out when the units
  // go, Returned when the last of them is back.
  // Returns { prior, updates }, or null when refused — setError has then shown why.
  const runItemTransition = useCallback(async (docId, action, data, extra = {}) => {
    const ref = doc(db, 'churches', churchId, 'items', docId);
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const prior = snap.exists() ? snap.data() : null;
      const { updates, error: reason } = transitionItem(prior, action, data);
      if (reason) return { reason };
      const now = new Date().toISOString();
      const resId = action === 'check_out' ? data.reservationId : action === 'return' ? reservationEnded(prior, updates) : null;
      if (resId) {
        const resRef = doc(db, 'churches', churchId, 'reservations', resId);
        const resSnap = await tx.get(resRef);
        const res = resSnap.exists() ? resSnap.data() : null;
        if (action === 'check_out') {
          const out = reservationCheckedOut(res, wholeUnits(data.qty) || 1, now);
          if (out.error) return { reason: out.error };
          tx.update(resRef, out.updates);
        } else if (res?.status === 'Checked Out') {
          tx.update(resRef, { status: 'Returned', returnedAt: now });
        }
      }
      if (action === 'delete') tx.delete(ref);
      else tx.update(ref, { ...extra, ...updates, updatedAt: now });
      return { prior, updates };
    });
    if (result.reason) { setError(result.reason); return null; }
    return result;
  }, [churchId]);

  // `prev` is the record as the page knew it, so the history row can name it when
  // `updates` does not (a bulk move) and can link a renamed ID to its old one.
  // A changed `quantity` is checked against what is on loan or in repair, in one
  // transaction with the rest of the edit: all of it saves, or none.
  const updateItem = useCallback(async (docId, { quantity, ...updates }, userId, _userName, prev = {}) => {
    const oldQuantity = itemStock(prev).quantity;
    const requantified = quantity !== undefined && quantity !== oldQuantity;
    try {
      if (requantified) {
        if (!await runItemTransition(docId, 'set_quantity', { quantity, from: oldQuantity }, updates)) return false;
      } else {
        await updateDoc(doc(db, 'churches', churchId, 'items', docId), {
          ...updates,
          updatedAt: new Date().toISOString()
        });
      }
      const renamed = updates.itemId && prev.itemId && updates.itemId !== prev.itemId;
      const moved = ['location', 'spot'].some(k => updates[k] !== undefined && updates[k] !== (prev[k] || ''));
      await logActivity('edit_item', updates.itemId || prev.itemId || docId, userId, {
        description: updates.description ?? prev.description,
        ...(moved && { location: updates.location ?? prev.location, spot: (updates.spot ?? prev.spot) || undefined }),
        ...(renamed && { previousItemId: prev.itemId }),
        ...(requantified && { quantity, previousQuantity: oldQuantity }),
      }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  // `data.qty` units (default 1) to `data.person`; `data.reservationId` = the approved reservation they go out on.
  const checkOutItem = useCallback(async (docId, data, userId, _userName) => {
    try {
      // Starts with the time, so ids sort in the order the loans were made.
      const loanId = Date.now().toString(36).padStart(9, '0') + Math.random().toString(36).slice(2, 7);
      const done = await runItemTransition(docId, 'check_out', { ...data, loanId, by: userId });
      if (!done) return false;
      await logActivity('check_out', done.prior.itemId || data.itemId, userId, {
        person: data.person,
        qty: wholeUnits(data.qty) || 1,
        purpose: data.purpose,
        ministry: data.ministry,
        expectedReturn: data.returnDate,
        loanId,
      }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  // `data` = { loanId, qty, damaged, condition }. Without qty, the whole loan comes back.
  const returnItem = useCallback(async (docId, data, userId, _userName) => {
    try {
      const done = await runItemTransition(docId, 'return', data);
      if (!done) return false;
      const { loans } = itemStock(done.prior);
      const loan = loans.find(l => l.id === data.loanId) || loans[0];
      const qty = wholeUnits(data.qty) || loan.qty;
      await logActivity('return', done.prior.itemId || data.itemId, userId, {
        condition: data.condition,
        returnedBy: loan.person,
        qty,
        damaged: (data.damaged ?? (data.condition === 'Damaged' ? qty : 0)) || undefined,
        loanId: loan.id,
      }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  // Move one loan's due date. `data` = { loanId, returnDate }; blank = no due date.
  const changeLoanDue = useCallback(async (docId, data, userId) => {
    try {
      const done = await runItemTransition(docId, 'set_due', data);
      if (!done) return false;
      const loan = itemStock(done.prior).loans.find(l => l.id === data.loanId);
      await logActivity('change_due', done.prior.itemId, userId, {
        person: loan.person,
        expectedReturn: data.returnDate || 'No due date',
        previousReturn: loan.returnDate,
        loanId: loan.id,
      }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  const deleteItem = useCallback(async (docId, itemId, userId, _userName) => {
    try {
      if (!await runItemTransition(docId, 'delete')) return false;
      await logActivity('delete_item', itemId, userId, {}, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  // `data.qty` retires that many of several (`data.fromRepair`: of those in repair); without it, the whole record.
  // Returns the record as it was before retiring, for Undo.
  const retireItem = useCallback(async (docId, data, userId, _userName) => {
    try {
      const done = await runItemTransition(docId, 'retire', { ...data, userId });
      if (!done) return false;
      const part = data.qty !== undefined;
      await logActivity('dispose', done.prior.itemId || data.itemId, userId, {
        reason: data.reason,
        notes: data.notes,
        qty: part ? wholeUnits(data.qty) : itemStock(done.prior).quantity,
        ...(part && { fromRepair: data.fromRepair || undefined, quantityLeft: done.updates.quantity, date: data.date, recoveryValue: data.recoveryValue }),
      }, docId);
      return done.prior;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  // `data` = { prior } to bring a whole record back, { qty, fromRepair, prior } to put back part of one.
  const unretireItem = useCallback(async (docId, data, userId) => {
    try {
      const done = await runItemTransition(docId, 'unretire', data);
      if (!done) return false;
      await logActivity('restore_item', done.prior.itemId, userId, { qty: data.qty ?? itemStock(done.prior).quantity }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  const markRepair = useCallback(async (docId, data, userId, _userName) => {
    try {
      const done = await runItemTransition(docId, 'repair', data);
      if (!done) return false;
      await logActivity('mark_repair', done.prior.itemId || data.itemId, userId, {
        issue: data.issue,
        handler: data.handler,
        qty: wholeUnits(data.qty) || 1,
      }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  const markRepaired = useCallback(async (docId, data, userId, _userName) => {
    try {
      const done = await runItemTransition(docId, 'repaired', data);
      if (!done) return false;
      await logActivity('mark_repaired', done.prior.itemId || data.itemId, userId, {
        qty: wholeUnits(data.qty) || itemStock(done.prior).repairQty,
      }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runItemTransition]);

  // ── Supplies ──
  const addSupply = useCallback(async (supply, userId, _userName) => {
    if (createBlocked('supply')) return false;
    try {
      const ref = await addDoc(collection(db, 'churches', churchId, 'supplies'), {
        ...supply,
        createdBy: userId,
        createdAt: new Date().toISOString()
      });
      await logActivity('add_supply', supply.supplyId, userId, { description: supply.description }, ref.id);
      return ref.id;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  // Decided from the current record in a transaction (lib/supplyStock.js), so two
  // people changing the same supply cannot overwrite each other.
  // `extra` = other fields saved with the change.
  // Returns { current, updates }, or null when refused (the reason has been shown).
  const runStockChange = useCallback(async (docId, action, data, extra = {}) => {
    const ref = doc(db, 'churches', churchId, 'supplies', docId);
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists() ? snap.data() : null;
      const { updates, error: reason } = changeStock(current, action, data);
      if (reason) return { reason };
      tx.update(ref, { ...extra, ...updates });
      return { current, updates };
    });
    if (result.reason) { setError(result.reason); return null; }
    return result;
  }, [churchId]);

  const useSupply = useCallback(async (docId, data, userId, _userName) => {
    try {
      const done = await runStockChange(docId, 'use', { qty: data.qty });
      if (!done) return false;
      await logActivity('use_supply', done.current.supplyId, userId, {
        quantityUsed: Number(data.qty),
        purpose: data.purpose,
        remaining: done.updates.quantity
      }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runStockChange]);

  const restockSupply = useCallback(async (docId, data, userId, _userName) => {
    try {
      const done = await runStockChange(docId, 'restock', { qty: data.qty, now: new Date().toISOString() });
      if (!done) return false;
      await logActivity('restock', done.current.supplyId, userId, {
        quantityAdded: Number(data.qty),
        source: data.source,
        newTotal: done.updates.quantity
      }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runStockChange]);

  // First count of a supply that is not counted. `data` = { quantity, minQuantity }.
  const setSupplyCount = useCallback(async (docId, data, userId) => {
    try {
      const done = await runStockChange(docId, 'set_count', data);
      if (!done) return false;
      await logActivity('set_count', done.current.supplyId, userId, { newTotal: done.updates.quantity }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runStockChange]);

  // `quantity` is present only when an admin corrected the count (null = not counted). It is
  // checked against `prev`, the record the form opened with, in one transaction with the
  // rest of the edit: all of it saves, or none.
  const updateSupply = useCallback(async (docId, { quantity, ...updates }, userId, _userName, prev = {}) => {
    try {
      if (quantity !== undefined) {
        if (!await runStockChange(docId, 'correct_count', { quantity, from: prev.quantity }, updates)) return false;
      } else {
        await updateDoc(doc(db, 'churches', churchId, 'supplies', docId), updates);
      }
      await logActivity('edit_supply', updates.supplyId || docId, userId, { description: updates.description, newTotal: quantity }, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, runStockChange]);

  const deleteSupply = useCallback(async (docId, supplyId, userId, _userName) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'supplies', docId));
      await logActivity('delete_supply', supplyId, userId, {}, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  // ── Move between Items and Supplies ──
  // One transaction: the new record is created and the old one deleted together,
  // or neither happens. As two separate writes, a blocked create was followed by
  // a delete that destroyed the record (COH-018).
  // What carries over is read from the current record, not from the page's copy.
  const moveRecord = useCallback(async ({ from, to, docId, build, check }) => {
    const srcRef = doc(db, 'churches', churchId, from, docId);
    const newRef = doc(collection(db, 'churches', churchId, to));
    return runTransaction(db, async (tx) => {
      const snap = await tx.get(srcRef);
      if (!snap.exists()) return { reason: 'That record no longer exists.' };
      const src = snap.data();
      const reason = check?.(src);
      if (reason) return { reason };
      tx.set(newRef, {
        description: src.description || '', location: src.location || '', spot: src.spot || '',
        roomDocId: src.roomDocId || '', roomName: src.roomName || '',
        ministry: src.ministry || '', tags: src.tags || [], notes: src.notes || '',
        ...build(src),
      });
      tx.delete(srcRef);
      return { src, newId: newRef.id };
    });
  }, [churchId]);

  // Without `supply.quantity`, the item's current quantity becomes the count.
  const moveItemToSupply = useCallback(async (docId, supply, userId) => {
    if (createBlocked('supply')) return false;
    try {
      const { src, newId, reason } = await moveRecord({
        from: 'items', to: 'supplies', docId,
        check: (item) => transitionItem(item, 'move').error,
        build: (item) => ({ ...supply, quantity: supply.quantity === undefined ? itemStock(item).quantity : supply.quantity, createdBy: userId, createdAt: new Date().toISOString() }),
      });
      if (reason) { setError(reason); return false; }
      await logActivity('add_supply', supply.supplyId, userId, { description: src.description }, newId);
      await logActivity('delete_item', src.itemId, userId, {}, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, moveRecord]);

  // `item` = { itemId, notes, quantity }; blank notes keep the supply's own, and without
  // `quantity` its current count carries over (1 when that is not a whole number above 0).
  const moveSupplyToItem = useCallback(async (docId, item, userId) => {
    if (createBlocked('item')) return false;
    try {
      const now = new Date().toISOString();
      const { src, newId, reason } = await moveRecord({
        from: 'supplies', to: 'items', docId,
        build: (supply) => ({ itemId: item.itemId, notes: item.notes || supply.notes || '', quantity: item.quantity ?? wholeUnits(supply.quantity) ?? 1, status: 'Available', condition: 'Good', createdBy: userId, createdAt: now, updatedAt: now }),
      });
      if (reason) { setError(reason); return false; }
      await logActivity('add_item', item.itemId, userId, { description: src.description }, newId);
      await logActivity('delete_supply', src.supplyId, userId, {}, docId);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId, moveRecord]);

  // ── Activity Log ──
  // Actor display text has one source: the authenticated profile loaded by
  // useAuth. Callers cannot supply a divergent name that the rules would reject
  // (DEC-2026-005). Intentionally no fallback: a malformed name-less profile
  // fails closed instead of creating a misleading audit row.
  // `recordDocId` ties an item/supply row to its document, so history survives a
  // renamed ID. Undefined details are dropped: Firestore rejects the whole row.
  const logActivity = useCallback(async (action, itemId, userId, details = {}, recordDocId = null) => {
    try {
      await addDoc(collection(db, 'churches', churchId, 'activityLog'), {
        action,
        itemId,
        performedBy: userId,
        performedByName: userProfile?.name,
        timestamp: serverTimestamp(),
        details: Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined)),
        ...(recordDocId && { recordDocId }),
      });
    } catch (err) {
      // Audit-log writes follow successful user actions. A failure here
      // means the action committed but the trail is missing — engineering
      // needs to see it in Sentry, but the user shouldn't see a confusing
      // toast over the operation they just successfully completed.
      handleErr(err, { op: 'logActivity', silent: true });
    }
  }, [churchId, userProfile?.name]);

  const { addListEntry, removeListEntry, renameListEntry, copySpaceName } =
    useSettingsLists({ churchId, userId: userProfile?.uid, isAdmin: userProfile?.role === 'admin', logActivity, handleErr, setError });

  // ── Reservations ──
  // Returns whether it was saved, like the item writes: callers must not say "booked"
  // otherwise (COH-020).
  const addReservation = useCallback(async (res, userId, userName) => {
    if (createBlocked('reservation')) return false;
    try {
      await addDoc(collection(db, 'churches', churchId, 'reservations'), {
        ...res,
        requestedBy: userId,
        requestedByName: userName,
        status: res.status || 'Pending', // auto-approve path passes 'Approved' (Phase 4)
        createdAt: new Date().toISOString()
      });
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  const updateReservation = useCallback(async (docId, updates) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'reservations', docId), updates);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  const changeReservationStatus = useReservationStatus({ churchId, handleErr, setError });

  // ── User management ──
  const updateUser = useCallback(async (userId, updates) => {
    try {
      await updateDoc(doc(db, 'users', userId), updates);
    } catch (err) { handleErr(err); }
  }, []);

  const removeUser = useCallback(async (userId) => {
    try {
      await deleteDoc(doc(db, 'users', userId));
    } catch (err) { handleErr(err); }
  }, []);

  // ── Maintenance Tickets ──
  const addTicket = useCallback(async (ticket, userId, userName) => {
    if (createBlocked('maintenance ticket')) return;
    try {
      // Atomic ticket numbering + doc create via one transaction on config/main.
      // The doc is minted in `workItems` (id `mnt_<bare>`, with a
      // `type: 'maintenance'` discriminator); the bare id is returned for linking.
      let ticketNumber;
      const configRef = doc(db, 'churches', churchId, 'config', 'main');
      const { ref, id: newId } = newTicketDocRef(churchId);
      await runTransaction(db, async (t) => {
        const configSnap = await t.get(configRef);
        const maxNum = (configSnap.data()?.maxTicketNumber || 0) + 1;
        ticketNumber = 'MNT-' + String(maxNum).padStart(3, '0');
        t.update(configRef, { maxTicketNumber: maxNum });
        t.set(ref, {
          ...ticket,
          type: 'maintenance',
          ticketNumber,
          createdBy: userId,
          createdByName: userName,
          status: ticket.status || 'Backlog',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          completedAt: null
        });
      });
      await logActivity('add_ticket', ticket.linkedItemId || ticketNumber, userId, { name: ticket.name, priority: ticket.priority });
      return newId;
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const updateTicket = useCallback(async (docId, updates) => {
    try {
      const data = { ...updates, updatedAt: new Date().toISOString() };
      if (updates.status === 'Complete' && !updates.completedAt) {
        data.completedAt = new Date().toISOString();
      }
      await updateDoc(ticketDocRef(churchId, docId), data);
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const addTicketComment = useCallback(async (ticketId, text, authorId, authorName) => {
    try {
      await addDoc(collection(ticketDocRef(churchId, ticketId), 'comments'), {
        text,
        authorId,
        authorName,
        createdAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const updateTicketComment = useCallback(async (ticketId, commentId, text) => {
    try {
      await updateDoc(doc(ticketDocRef(churchId, ticketId), 'comments', commentId), {
        text, updatedAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const deleteTicketComment = useCallback(async (ticketId, commentId) => {
    try {
      await deleteDoc(doc(ticketDocRef(churchId, ticketId), 'comments', commentId));
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const deleteTicket = useCallback(async (docId) => {
    try {
      const ref = ticketDocRef(churchId, docId);
      const snap = await getDoc(ref);
      const linkedTaskDocId = snap.exists() ? snap.data()?.linkedTaskDocId : null;
      await deleteDoc(ref);
      if (linkedTaskDocId) {
        updateDoc(taskDocRef(churchId, linkedTaskDocId), { linkedTicketDocId: null }).catch(() => {});
      }
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const addMaintenanceTags = useCallback(async (tags) => {
    if (!tags.length) return;
    try {
      await updateDoc(doc(db, 'churches', churchId, 'config', 'settings'), {
        maintenanceTags: arrayUnion(...tags)
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Tasks ──
  const addTask = useCallback(async (task, userId, userName) => {
    if (createBlocked('task')) return;
    try {
      // The doc is minted in `workItems` (id `task_<bare>`, with a
      // `type: 'task'` discriminator); the bare id is returned for linking.
      let taskNumber;
      const configRef = doc(db, 'churches', churchId, 'config', 'main');
      const { ref: newDocRef, id: newId } = newTaskDocRef(churchId);
      await runTransaction(db, async (t) => {
        const configSnap = await t.get(configRef);
        const maxNum = (configSnap.data()?.maxTaskNumber || 0) + 1;
        taskNumber = 'TSK-' + String(maxNum).padStart(3, '0');
        // lastTaskDocId (the REAL doc id) lets the rules admit this bump for a
        // plain member: +1 only, alongside creating that task (firestore.rules).
        t.set(configRef, { maxTaskNumber: maxNum, lastTaskDocId: newDocRef.id }, { merge: true });
        t.set(newDocRef, {
          ...task,
          type: 'task',
          taskNumber,
          createdBy: userId,
          createdByName: userName,
          status: task.status || 'Backlog',
          visibility: task.visibility || 'team',
          sharedWith: task.sharedWith || [],
          // COH-006 gate 1: uid projections of the object arrays, written by every
          // creation path because they all funnel through here. Inert until gate 3.
          sharedWithUids: uidsOf(task.sharedWith),
          assigneeUids: uidsOf(task.assignees),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          completedAt: null,
          // COH-007 additive gate: every task is born active. Written here and by
          // the server twin in generateRecurringTemplateTasks so that, once the
          // backfill has run, EVERY task carries the pair — which is what lets
          // the reader gate's `archived == false` equality filters be trusted.
          // Inert until then: no reader filters on it yet. Maintenance tickets
          // deliberately do NOT get these fields (A1) — an equality filter on a
          // missing field matches nothing, and the maintenance arm is unfiltered.
          archived: false,
          archivedAt: null
        });
      });
      const addLogDetails = { priority: task.priority };
      if (task.visibility !== 'private' && task.visibility !== 'shared') addLogDetails.name = task.name;
      await logActivity('add_task', taskNumber, userId, addLogDetails);
      return newId;
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const updateTask = useCallback(async (docId, updates, userId, userName, taskNumber) => {
    try {
      const { taskNumber: _tn, createdBy: _cb, createdByName: _cbn, createdAt: _ca, _docId, ...safe } = updates;
      const data = { ...safe, updatedAt: new Date().toISOString() };
      // COH-006 gate 1: a write that changes either object array must move its uid
      // projection in the same update, or the two drift and gate 4's rule reads a
      // stale membership. Derived here rather than at the ~10 call sites that edit
      // assignees or sharing, so no path can forget.
      if ('sharedWith' in safe) data.sharedWithUids = uidsOf(safe.sharedWith);
      if ('assignees' in safe) data.assigneeUids = uidsOf(safe.assignees);
      if (updates.status === 'Complete' && !updates.completedAt) {
        data.completedAt = new Date().toISOString();
      }
      await updateDoc(taskDocRef(churchId, docId), data);
      if (userId) {
        const action = safe.status === 'Complete' ? 'complete_task' : 'update_task';
        const updateLogDetails = { ...(safe.status ? { status: safe.status } : {}) };
        if (safe.name && safe.visibility !== 'private' && safe.visibility !== 'shared') updateLogDetails.name = safe.name;
        await logActivity(action, taskNumber || docId, userId, updateLogDetails);
      }
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  // ── COH-007 — the on-demand archive reader ──────────────────────────────
  //
  // Four one-shot server reads, NOT a sixth listener: the whole point of
  // archiving is to keep old completed work out of the always-live subscriptions.
  //
  // Three properties this owes the caller, each of which has already been got
  // wrong somewhere in this file's history:
  //
  //   1. It never throws. A failed arm returns `complete: false` with the arm
  //      named, because "the shared query was denied" and "you have no shared
  //      archived tasks" are the same empty list, and presenting the first as the
  //      second is the failure COH-006's work store exists to prevent.
  //   2. It applies no second authorization filter. Firestore decided access
  //      against the canonical uid arrays; re-deciding it here could only hide
  //      tasks the rules lawfully returned (A5, review H2).
  //   3. It is bounded (DEC-2026-018). `since` is a `completedAt` floor, and the
  //      caller states the loaded window on screen — silent pagination under
  //      unchanged copy would make a fruitless search untrustworthy.
  const loadArchivedTasks = useCallback(async ({ since = null, max = ARCHIVE_ARM_LIMIT } = {}) => {
    const workRef = collection(db, 'churches', churchId, 'workItems');
    const arms = taskQueryArms({ uid: userProfile?.uid, archived: true, since, max });
    const results = new Map();
    const failures = [];
    await Promise.all(arms.map(async (arm) => {
      try {
        const snap = await getDocs(query(workRef, ...armConstraints(arm)));
        const found = new Map();
        for (const d of snap.docs) found.set(d.id, { _docId: stripWorkPrefix(d.id), ...d.data() });
        results.set(arm.key, found);
      } catch (err) {
        failures.push({ arm: arm.key, code: err?.code || 'unknown' });
        handleErr(err);
      }
    }));
    return {
      items: mergeArchiveArms(results),
      complete: failures.length === 0,
      failures,
      since,
      loadedAt: new Date().toISOString(),
    };
  }, [churchId, userProfile?.uid]);

  // The one archived -> active transition. Exactly the five fields the rules'
  // affectedKeys allowlist admits, and nothing else: adding so much as a `name`
  // here turns every reopen into a permission-denied, and that is deliberate —
  // a reopen that could also rewrite content would let a client delete
  // `nextRecurrenceCreatedAt` and mint a duplicate recurring successor (A14).
  const reopenTask = useCallback(async (docId, userId, taskNumber) => {
    try {
      await updateDoc(taskDocRef(churchId, docId), {
        archived: false,
        archivedAt: null,
        status: 'Backlog',
        completedAt: null,
        updatedAt: new Date().toISOString(),
      });
      if (userId) await logActivity('reopen_task', taskNumber || docId, userId, {});
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const deleteTask = useCallback(async (docId, task, userId, _userName) => {
    try {
      const taskNumber = typeof task === 'string' ? task : (task?.taskNumber || docId);
      const photoUrls = typeof task === 'object' ? (task?.photos || []) : [];
      const linkedJobDocId = typeof task === 'object' ? task?.linkedJobDocId : null;
      const linkedTicketDocId = typeof task === 'object' ? task?.linkedTicketDocId : null;
      const linkedReservationDocId = typeof task === 'object' ? task?.linkedReservationDocId : null;
      const taskRef = taskDocRef(churchId, docId);
      const commentsSnap = await getDocs(collection(taskRef, 'comments'));
      const batch = writeBatch(db);
      commentsSnap.docs.forEach(d => batch.delete(d.ref));
      batch.delete(taskRef);
      await batch.commit();
      if (photoUrls.length > 0) {
        await Promise.allSettled(photoUrls.map(url => {
          try { return deleteObject(stRef(storage, url)); } catch { return Promise.resolve(); }
        }));
      }
      if (linkedJobDocId) {
        updateDoc(doc(db, 'churches', churchId, 'jobListings', linkedJobDocId), { linkedTaskDocId: null }).catch(() => {});
      }
      if (linkedTicketDocId) {
        updateDoc(ticketDocRef(churchId, linkedTicketDocId), { linkedTaskDocId: null }).catch(() => {});
      }
      if (linkedReservationDocId) {
        updateDoc(doc(db, 'churches', churchId, 'reservations', linkedReservationDocId), { linkedSetupTaskDocId: null }).catch(() => {});
      }
      if (userId) await logActivity('delete_task', taskNumber, userId, {});
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const addTaskComment = useCallback(async (taskId, text, authorId, authorName, mentions) => {
    if (!text || !text.trim()) return;
    try {
      const data = { text, authorId, authorName, createdAt: new Date().toISOString() };
      if (mentions && mentions.length > 0) data.mentions = mentions;
      await addDoc(collection(taskDocRef(churchId, taskId), 'comments'), data);
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const updateTaskComment = useCallback(async (taskId, commentId, text) => {
    try {
      await updateDoc(doc(taskDocRef(churchId, taskId), 'comments', commentId), {
        text, updatedAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const deleteTaskComment = useCallback(async (taskId, commentId) => {
    try {
      await deleteDoc(doc(taskDocRef(churchId, taskId), 'comments', commentId));
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const addTaskTags = useCallback(async (tags) => {
    if (!tags.length) return;
    try {
      await updateDoc(doc(db, 'churches', churchId, 'config', 'settings'), {
        taskTags: arrayUnion(...tags)
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Task Templates ──
  const addTaskTemplate = useCallback(async (template, userId, userName) => {
    if (createBlocked('task template')) return;
    try {
      const ref = await addDoc(collection(db, 'churches', churchId, 'taskTemplates'), {
        ...template,
        createdBy: userId,
        createdByName: userName,
        createdAt: new Date().toISOString(),
      });
      await logActivity('create_template', template.name || ref.id, userId, { recurrence: template.recurrence });
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const deleteTaskTemplate = useCallback(async (docId, userId, _userName) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'taskTemplates', docId));
      if (userId) await logActivity('delete_template', docId, userId, {});
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  // ── Bundles ──
  // Each returns whether it was saved.
  const addBundle = useCallback(async (bundle, userId, userName) => {
    if (createBlocked('bundle')) return false;
    try {
      await addDoc(collection(db, 'churches', churchId, 'bundles'), {
        ...bundle,
        createdBy: userId,
        createdByName: userName,
        createdAt: new Date().toISOString()
      });
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  const updateBundle = useCallback(async (docId, updates) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'bundles', docId), updates);
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  const deleteBundle = useCallback(async (docId) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'bundles', docId));
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  // ── Notification config ──
  const updateNotificationConfig = useCallback(async (updates) => {
    try {
      await setDoc(doc(db, 'churches', churchId, 'config', 'notifications'), updates, { merge: true });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Audits ──
  const addAudit = useCallback(async (audit, userId, userName) => {
    if (createBlocked('audit')) return false;
    try {
      await addDoc(collection(db, 'churches', churchId, 'audits'), {
        ...audit,
        conductedBy: userId,
        conductedByName: userName,
        createdAt: new Date().toISOString(),
      });
      return true;
    } catch (err) { handleErr(err); return false; }
  }, [churchId]);

  const updateAudit = useCallback(async (docId, updates) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'audits', docId), updates);
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Suggestions ──
  const submitSuggestion = useCallback(async (text, category, userId, userName, churchName) => {
    try {
      await addDoc(collection(db, 'suggestions'), {
        text,
        category,
        submittedBy: userId,
        submittedByName: userName,
        churchId,
        churchName,
        submittedAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const loadSuggestions = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, 'suggestions'), orderBy('submittedAt', 'desc'), limit(100)));
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (err) {
      handleErr(err);
      return [];
    }
  }, []);

  // ── Vendors ──
  const addVendor = useCallback(async (vendor) => {
    if (createBlocked('vendor')) return;
    try {
      await addDoc(collection(db, 'churches', churchId, 'vendors'), {
        ...vendor,
        createdAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const updateVendor = useCallback(async (docId, updates) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'vendors', docId), updates);
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const deleteVendor = useCallback(async (docId) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'vendors', docId));
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Rooms/Spaces ──
  const addRoom = useCallback(async (room) => {
    if (createBlocked('space')) return;
    try {
      const ref = await addDoc(collection(db, 'churches', churchId, 'rooms'), {
        ...room,
        active: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return ref.id;
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const updateRoom = useCallback(async (docId, updates) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'rooms', docId), {
        ...updates,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) { handleErr(err); return false; }
    return updates.name === undefined ? true : copySpaceName(docId, updates.name);
  }, [churchId, copySpaceName]);

  const deleteRoom = useCallback(async (docId) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'rooms', docId));
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const dismissPublicRequest = useCallback(async (docId) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'publicRequests', docId), { status: 'dismissed' });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Access People ──
  const addAccessPerson = useCallback(async (person, userId) => {
    if (createBlocked('person')) return;
    try {
      await addDoc(collection(db, 'churches', churchId, 'accessPeople'), {
        ...person,
        active: true,
        createdBy: userId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const updateAccessPerson = useCallback(async (docId, updates) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'accessPeople', docId), {
        ...updates,
        updatedAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const archiveAccessPerson = useCallback(async (docId) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'accessPeople', docId), {
        active: false,
        updatedAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Time Entries (contractor / labor hours) ──
  const addTimeEntry = useCallback(async (entry) => {
    try {
      await addDoc(collection(db, 'churches', churchId, 'timeEntries'), {
        ...entry,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } catch (err) { handleErr(err, { op: 'addTimeEntry', hub: 'people_access' }); }
  }, [churchId]);

  const updateTimeEntry = useCallback(async (docId, updates) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'timeEntries', docId), {
        ...updates,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) { handleErr(err, { op: 'updateTimeEntry', hub: 'people_access' }); }
  }, [churchId]);

  const deleteTimeEntry = useCallback(async (docId) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'timeEntries', docId));
    } catch (err) { handleErr(err, { op: 'deleteTimeEntry', hub: 'people_access' }); }
  }, [churchId]);

  // ── Access Records ──
  const addAccessRecord = useCallback(async (record) => {
    try {
      await addDoc(collection(db, 'churches', churchId, 'accessRecords'), {
        ...record,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const updateAccessRecord = useCallback(async (docId, updates) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'accessRecords', docId), {
        ...updates,
        updatedAt: new Date().toISOString()
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const deleteAccessRecord = useCallback(async (docId) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'accessRecords', docId));
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const addPeopleAccessRequirement = useCallback(async (requirement) => {
    if (createBlocked('requirement')) return;
    try {
      await updateDoc(doc(db, 'churches', churchId, 'config', 'settings'), {
        peopleAccessRequirements: arrayUnion(requirement)
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const linkAccessPerson = useCallback(async (docId, userId) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'accessPeople', docId), { userId, updatedAt: new Date().toISOString() });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const unlinkAccessPerson = useCallback(async (docId) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'accessPeople', docId), { userId: null, updatedAt: new Date().toISOString() });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  const removePeopleAccessRequirement = useCallback(async (reqId) => {
    try {
      // F-RC-1 from the 2026-05-12 audit: previously this read the settings
      // doc, filtered the array client-side, and wrote the result back without
      // a transaction. Two admins removing two DIFFERENT requirements
      // concurrently would each read the original array, filter out their
      // chosen entry, and write — last write wins, resurrecting the first
      // removal. Now atomic via runTransaction.
      const settingsRef = doc(db, 'churches', churchId, 'config', 'settings');
      await runTransaction(db, async (t) => {
        const snap = await t.get(settingsRef);
        const reqs = (snap.data()?.peopleAccessRequirements || []).filter(r => r.id !== reqId);
        t.update(settingsRef, { peopleAccessRequirements: reqs });
      });
    } catch (err) { handleErr(err); }
  }, [churchId]);

  // ── Job Hub ──
  const addJobListingSeries = useCallback(async (job, recurrenceFreq, seriesEndDate, userId, userName) => {
    if (createBlocked('job')) return;
    try {
      const dates = generateRecurrenceDates(job.scheduledDate, recurrenceFreq, seriesEndDate);
      if (dates.length === 0) throw new Error('No dates generated. Check recurrence end date.');

      const configRef = doc(db, 'churches', churchId, 'config', 'main');
      const refs = dates.map(() => doc(collection(db, 'churches', churchId, 'jobListings')));
      const seriesGroupId = refs[0].id;
      let firstJobNumber;
      await runTransaction(db, async (t) => {
        const configSnap = await t.get(configRef);
        const startNum = (configSnap.data()?.maxJobNumber || 0) + 1;
        t.update(configRef, { maxJobNumber: startNum + dates.length - 1 });
        refs.forEach((ref, i) => {
          const jobNumber = 'JOB-' + String(startNum + i).padStart(3, '0');
          if (i === 0) firstJobNumber = jobNumber;
          t.set(ref, {
            ...job,
            scheduledDate: dates[i],
            jobNumber,
            recurrenceGroupId: seriesGroupId,
            recurrenceFreq,
            seriesEndDate,
            // Roster lives in subcollections (audit H1); parent holds counters.
            signupCount: 0,
            waitlistCount: 0,
            createdBy: userId,
            createdByName: userName,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        });
      });
      await logActivity('post_job', `${firstJobNumber} (series ×${dates.length})`, userId, { title: job.title, recurrenceFreq });
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const addJobListing = useCallback(async (job, userId, userName) => {
    if (createBlocked('job')) return;
    try {
      const configRef = doc(db, 'churches', churchId, 'config', 'main');
      const newDocRef = doc(collection(db, 'churches', churchId, 'jobListings'));
      let jobNumber;
      await runTransaction(db, async (t) => {
        const configSnap = await t.get(configRef);
        const maxNum = (configSnap.data()?.maxJobNumber || 0) + 1;
        jobNumber = 'JOB-' + String(maxNum).padStart(3, '0');
        t.update(configRef, { maxJobNumber: maxNum });
        t.set(newDocRef, {
          ...job,
          jobNumber,
          // Roster lives in subcollections (audit H1); parent holds counters.
          signupCount: 0,
          waitlistCount: 0,
          createdBy: userId,
          createdByName: userName,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
      });
      await logActivity('post_job', jobNumber, userId, { title: job.title });
      return newDocRef.id; // callers (e.g. task → Job convert) need the new id to write the backref
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const updateJobListing = useCallback(async (docId, updates, userId, userName, jobNumber) => {
    try {
      // Capture jobNumber so the activity log shows JOB-### not a docId.
      // Prefer the explicit param; fall back to updates.jobNumber if a caller passes it.
      const jobNumberForLog = jobNumber || updates.jobNumber;
      // Strip server-managed and identity fields. A stale doc passed in as
      // `updates` would otherwise clobber waitlist state, dedupe stamps, or
      // recurrence metadata.
      const {
        createdBy: _cb, createdByName: _cbn, jobNumber: _jn,
        signups: _s, waitlist: _w, signupCount: _sc, waitlistCount: _wc,
        cancellationEmailSentAt: _ce, lastReminderSentDate: _lr, lastPosterNotifiedByActors: _lp,
        recurrenceGroupId: _rg, recurrenceFreq: _rf, seriesEndDate: _se, newJobsDigestSent: _nd,
        ...safeUpdates
      } = updates;

      // If spotsTotal is being reduced, run a transaction to verify it doesn't go below current signup count.
      if (safeUpdates.spotsTotal !== undefined) {
        const jobRef = doc(db, 'churches', churchId, 'jobListings', docId);
        await runTransaction(db, async (t) => {
          const snap = await t.get(jobRef);
          if (!snap.exists()) return;
          const currentSignups = (snap.data().signupCount || 0);
          if (safeUpdates.spotsTotal < currentSignups) {
            throw new Error(`Cannot reduce spots below current signup count (${currentSignups}).`);
          }
          t.update(jobRef, { ...safeUpdates, updatedAt: new Date().toISOString() });
        });
      } else {
        await updateDoc(doc(db, 'churches', churchId, 'jobListings', docId), {
          ...safeUpdates,
          updatedAt: new Date().toISOString()
        });
      }
      if (userId) await logActivity('update_job', jobNumberForLog || docId, userId, { title: updates.title, status: updates.status });
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const deleteJobListing = useCallback(async (docId, userId, userName, jobNumber) => {
    try {
      const ref = doc(db, 'churches', churchId, 'jobListings', docId);
      const snap = await getDoc(ref);
      const linkedTaskDocId = snap.exists() ? snap.data()?.linkedTaskDocId : null;
      await deleteDoc(ref);
      if (linkedTaskDocId) {
        updateDoc(taskDocRef(churchId, linkedTaskDocId), { linkedJobDocId: null }).catch(() => {});
      }
      await clearJobSwapRequests([docId]);
      if (userId) await logActivity('delete_job', jobNumber || docId, userId, {});
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  // Updates all series jobs with scheduledDate >= fromDate atomically via runTransaction.
  // Returns { count, affected: [{docId, signupCount}] } so callers can fan out
  // per-job side effects (e.g. firing sendJobCancelledEmails on a series cancel).
  const updateJobListingSeries = useCallback(async (groupId, fromDate, updates, userId, _userName) => {
    try {
      const {
        createdBy: _cb, createdByName: _cbn, jobNumber: _jn,
        signups: _s, waitlist: _w, signupCount: _sc, waitlistCount: _wc, scheduledDate: _sd,
        cancellationEmailSentAt: _ce, lastReminderSentDate: _lr, lastPosterNotifiedByActors: _lp,
        recurrenceGroupId: _rg, recurrenceFreq: _rf, seriesEndDate: _se, newJobsDigestSent: _nd,
        ...safeUpdates
      } = updates;
      // Fetch refs first (outside transaction — query can't run inside a transaction)
      const snap = await getDocs(query(
        collection(db, 'churches', churchId, 'jobListings'),
        where('recurrenceGroupId', '==', groupId),
        where('scheduledDate', '>=', fromDate)
      ));
      if (snap.empty) return { count: 0, affected: [] };
      const refs = snap.docs.map(d => d.ref);
      const affected = [];
      await runTransaction(db, async (t) => {
        const docs = await Promise.all(refs.map(ref => t.get(ref)));
        if (safeUpdates.spotsTotal !== undefined) {
          for (const d of docs) {
            if (!d.exists()) continue;
            const cnt = (d.data().signupCount || 0);
            if (safeUpdates.spotsTotal < cnt) {
              throw new Error(`Cannot reduce spots — ${d.data().jobNumber || d.id} has ${cnt} signup(s) which would exceed the new limit.`);
            }
          }
        }
        const now = new Date().toISOString();
        affected.length = 0;
        docs.forEach(d => {
          if (!d.exists()) return;
          t.update(d.ref, { ...safeUpdates, updatedAt: now });
          affected.push({ docId: d.id, signupCount: (d.data().signupCount || 0) });
        });
      });
      await logActivity('update_job', `${updates.title || groupId} (series ×${refs.length})`, userId, { title: updates.title });
      return { count: refs.length, affected };
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  // Data #1 from the 2026-05-12 audit: previously these batch-deleted series
  // jobs without clearing linkedTaskDocId on any task that pointed back at
  // them. The corresponding Task kept a stale "Linked Job" chip pointing at
  // a doc that no longer exists. Single-job deleteJobListing already cleans
  // its back-ref (line ~960); mirror the same cleanup here for both series
  // delete paths.
  async function clearLinkedTaskBackRefs(docs) {
    const linkedTaskDocIds = docs
      .map(d => d.exists() ? d.data()?.linkedTaskDocId : null)
      .filter(Boolean);
    if (linkedTaskDocIds.length === 0) return;
    // Best-effort fire-and-forget. If a task was also deleted concurrently
    // we don't want the series delete to fail; just log + Sentry on errors.
    await Promise.allSettled(linkedTaskDocIds.map(taskId =>
      updateDoc(taskDocRef(churchId, taskId), { linkedJobDocId: null })
    ));
  }

  // Audit L4: jobSwapRequests would be orphaned (litter) when their job is
  // deleted. Best-effort cleanup keyed on jobDocId; a failure here must never
  // fail the job delete itself.
  async function clearJobSwapRequests(docIds) {
    if (!docIds || docIds.length === 0) return;
    try {
      const snaps = await Promise.all(docIds.map(id => getDocs(query(
        collection(db, 'churches', churchId, 'jobSwapRequests'),
        where('jobDocId', '==', id)
      ))));
      const refs = snaps.flatMap(s => s.docs.map(d => d.ref));
      if (refs.length === 0) return;
      const batch = writeBatch(db);
      refs.forEach(r => batch.delete(r));
      await batch.commit();
    } catch (err) {
      console.error('[ChurchOpsHub] clearJobSwapRequests failed', err);
    }
  }

  // Deletes all jobs in a recurring series from a given date onward.
  const deleteJobListingSeriesFrom = useCallback(async (groupId, fromDate, userId, _userName) => {
    try {
      const snap = await getDocs(query(
        collection(db, 'churches', churchId, 'jobListings'),
        where('recurrenceGroupId', '==', groupId),
        where('scheduledDate', '>=', fromDate)
      ));
      if (snap.empty) return;
      await clearLinkedTaskBackRefs(snap.docs);
      const batch = writeBatch(db);
      snap.docs.forEach(d => batch.delete(d.ref));
      await batch.commit();
      await clearJobSwapRequests(snap.docs.map(d => d.id));
      await logActivity('delete_job', `series from ${fromDate} ×${snap.size}`, userId, {});
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  // Deletes all jobs in a recurring series.
  const deleteJobListingSeries = useCallback(async (groupId, userId, _userName) => {
    try {
      const snap = await getDocs(query(
        collection(db, 'churches', churchId, 'jobListings'),
        where('recurrenceGroupId', '==', groupId)
      ));
      if (snap.empty) return;
      await clearLinkedTaskBackRefs(snap.docs);
      const batch = writeBatch(db);
      snap.docs.forEach(d => batch.delete(d.ref));
      await batch.commit();
      await clearJobSwapRequests(snap.docs.map(d => d.id));
      await logActivity('delete_job', `series ×${snap.size}`, userId, {});
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  // Roster mutations (audit H1/H2, 2026-05-22): signups/waitlist live in
  // protected per-uid subcollections written exclusively by Cloud Functions,
  // which enforce compliance/waiver/capacity server-side. These wrappers call
  // those functions; activity logging stays client-side as before.
  const signUpForJob = useCallback(async (docId, userId, _userName, waiverAccepted, jobNumber) => {
    try {
      const fn = httpsCallable(getFunctions(), 'jobSignUp');
      const { data } = await fn({ churchId, jobDocId: docId, waiverAccepted: !!waiverAccepted });
      // The server returns a structured `{ error, code }` for user-facing
      // signup blocks (job full waitlist-cap reached, already signed up,
      // compliance missing, waiver required, hub off). Surfaced verbatim
      // by the caller; `code` lets the UI route compliance vs. capacity
      // vs. waiver without regex-matching the message.
      if (data?.error) return { error: data.error, code: data.code || 'unknown' };
      if (data?.wasWaitlisted) {
        await logActivity('signup_job', jobNumber || docId, userId, { waitlisted: true });
        return { wasWaitlisted: true };
      }
      await logActivity('signup_job', jobNumber || docId, userId, {});
      return { success: true };
    } catch (err) {
      handleErr(err, { op: 'signUpForJob', hub: 'jobs' });
      return { error: 'Sign-up failed. Please try again.', code: 'thrown' };
    }
  }, [churchId]);

  const withdrawFromJob = useCallback(async (docId, uid, actorId, _actorName, jobNumber) => {
    try {
      const fn = httpsCallable(getFunctions(), 'jobWithdraw');
      const { data } = await fn({ churchId, jobDocId: docId, uid });
      const wasSignedUp = !!data?.wasSignedUp;
      const wasOnWaitlist = !!data?.wasOnWaitlist;
      if (wasSignedUp && actorId) {
        const action = actorId !== uid ? 'admin_remove_job' : 'withdraw_job';
        await logActivity(action, jobNumber || docId, actorId, { removedUid: uid });
      }
      return { wasSignedUp, wasOnWaitlist };
    } catch (err) { handleErr(err, { op: 'withdrawFromJob', hub: 'jobs' }); throw err; }
  }, [churchId]);

  const updateJobSignupAttendance = useCallback(async (docId, uid, attended) => {
    try {
      const fn = httpsCallable(getFunctions(), 'jobSetAttendance');
      const { data } = await fn({ churchId, jobDocId: docId, uid, attended });
      return { updated: !!data?.updated };
    } catch (err) { handleErr(err, { op: 'updateJobSignupAttendance', hub: 'jobs' }); throw err; }
  }, [churchId]);

  // ── Job Swap Requests ──
  const getJobSwapRequests = useCallback(async (jobDocId) => {
    try {
      const snap = await getDocs(query(
        collection(db, 'churches', churchId, 'jobSwapRequests'),
        where('jobDocId', '==', jobDocId)
      ));
      return snap.docs.map(d => ({ _docId: d.id, ...d.data() }));
    } catch (err) { handleErr(err); return []; }
  }, [churchId]);

  // Read-only fetch of the current member's pending swap request for a job
  // (returns the first match or null). Used by the "Withdraw Request" affordance
  // — Firestore rules let members read their own jobSwapRequest documents.
  const getMyJobSwapRequest = useCallback(async (jobDocId, uid) => {
    try {
      const snap = await getDocs(query(
        collection(db, 'churches', churchId, 'jobSwapRequests'),
        where('jobDocId', '==', jobDocId),
        where('uid', '==', uid)
      ));
      const docs = snap.docs.map(d => ({ _docId: d.id, ...d.data() }));
      return docs[0] || null;
    } catch (err) { handleErr(err); return null; }
  }, [churchId]);

  const addJobSwapRequest = useCallback(async (jobDocId, uid, name, note) => {
    try {
      // Audit L4: cap the free-text note (the firestore.rules create rule
      // enforces the same 1000-char bound server-side).
      const ref = await addDoc(collection(db, 'churches', churchId, 'jobSwapRequests'), {
        jobDocId, uid, name: name || '', note: (note || '').slice(0, 1000),
        createdAt: new Date().toISOString()
      });
      return ref.id;
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const deleteJobSwapRequest = useCallback(async (docId) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'jobSwapRequests', docId));
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const addJobAnnouncement = useCallback(async (ann, userId, userName) => {
    if (createBlocked('announcement')) return;
    try {
      const ref = await addDoc(collection(db, 'churches', churchId, 'jobAnnouncements'), {
        ...ann,
        createdBy: userId,
        createdByName: userName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      await logActivity('post_announcement', ref.id, userId, { title: ann.title });
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const updateJobAnnouncement = useCallback(async (docId, updates, userId, _userName) => {
    try {
      await updateDoc(doc(db, 'churches', churchId, 'jobAnnouncements', docId), {
        ...updates,
        updatedAt: new Date().toISOString()
      });
      if (userId) await logActivity('update_announcement', docId, userId, { title: updates.title });
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  const deleteJobAnnouncement = useCallback(async (docId, userId, _userName) => {
    try {
      await deleteDoc(doc(db, 'churches', churchId, 'jobAnnouncements', docId));
      if (userId) await logActivity('delete_announcement', docId, userId, {});
    } catch (err) { handleErr(err); throw err; }
  }, [churchId]);

  // Pair with the capped activityLog subscription. Returns the next N
  // entries strictly OLDER than the supplied raw cursor (legacy ISO string or
  // Firestore Timestamp) via a one-shot
  // getDocs (no live updates — those would re-introduce the unbounded-read
  // cost the cap exists to prevent).
  const loadOlderActivityLog = useCallback(async (beforeTimestamp, batchSize = 100) => {
    if (!churchId || !beforeTimestamp) return [];
    try {
      const q = query(
        collection(db, 'churches', churchId, 'activityLog'),
        orderBy('timestamp', 'desc'),
        startAfter(beforeTimestamp),
        limit(batchSize)
      );
      const snap = await getDocs(q);
      return snap.docs.map(activityDoc);
    } catch (err) { handleErr(err); return []; }
  }, [churchId]);

  // One-shot, date-bounded fetch of every activityLog entry at-or-after
  // `sinceTimestamp` (an ISO string). The live `activityLog` subscription is
  // capped at 100 to protect read cost, which silently truncated analytics on
  // older churches — Insights uses this instead to compute over a real window
  // (e.g. trailing 12 months). Pages with startAfter so a busy church doesn't
  // pull one giant snapshot; a hard `maxEntries` ceiling backstops runaway
  // reads. Returns oldest→newest.
  //
  // Historical rows store ISO strings; COH-002 rows store Firestore
  // Timestamps, and an inequality filter is type-scoped, so BOTH lanes are
  // queried and merged (src/lib/activity-lanes.js — shared with the server
  // digest, which had the same defect; COH-012 part B). Each lane is one `>=`
  // of its own type and nothing else: the `< Timestamp(0)` upper bound the
  // first version put on the string lane made it a mixed-type range, which
  // matches NOTHING in production — measured 0 rows on FXCC 2026-09-18 — so
  // Insights was silently computing over the Timestamp lane alone.
  // Every history row of one item or supply. Equality-only queries use the automatic
  // single-field indexes; sorting happens in mergeHistory. Older rows carry only the
  // display id, so a renamed record's earlier ids are followed. null = could not load.
  const loadRecordHistory = useCallback(async (docId, displayId, createdAt) => {
    if (!churchId || !docId) return [];
    try {
      const log = collection(db, 'churches', churchId, 'activityLog');
      const fetchRows = async (field, value) => (await getDocs(query(log, where(field, '==', value)))).docs.map(activityDoc);
      const rows = await fetchRows('recordDocId', docId);
      const ids = new Set([displayId, ...rows.map(r => r.details?.previousItemId)].filter(Boolean));
      const older = await Promise.all([...ids].map(async id => (await fetchRows('itemId', id)).filter(r => isRowForRecord(r, docId, id, createdAt))));
      return mergeHistory(rows, ...older);
    } catch (err) { handleErr(err, { op: 'loadRecordHistory', silent: true }); return null; }
  }, [churchId]);

  const loadActivityLogSince = useCallback(async (sinceTimestamp, { batchSize = 500, maxEntries = 5000 } = {}) => {
    if (!churchId || !sinceTimestamp) return [];
    try {
      async function fetchLane(startValue) {
        const lane = [];
        let cursor = null;
        for (;;) {
          const clauses = [
            collection(db, 'churches', churchId, 'activityLog'),
            where('timestamp', '>=', startValue),
            orderBy('timestamp', 'asc'),
            limit(batchSize),
          ];
          if (cursor) clauses.splice(clauses.length - 1, 0, startAfter(cursor));
          const snap = await getDocs(query(...clauses));
          if (snap.empty) break;
          lane.push(...snap.docs.map(activityDoc));
          if (snap.size < batchSize || lane.length >= maxEntries) break;
          cursor = snap.docs[snap.docs.length - 1].data().timestamp;
        }
        return lane;
      }

      const bounds = activityLaneBounds(sinceTimestamp, Timestamp);
      const lanes = await Promise.all([fetchLane(bounds.legacy.gte), fetchLane(bounds.current.gte)]);
      return mergeActivityLanes(lanes, { maxEntries });
    } catch (err) { handleErr(err); return []; }
  }, [churchId]);

  // The interim store filter that lived here is gone (COH-006 gate 3). It was
  // compensating for an unconstrained listener that no longer exists: the five
  // constrained queries above deliver only what this user may read, so filtering
  // the result again would be a second, drifting definition of visibility on top
  // of the rules that now enforce it. WorkBoard keeps its own canSeeTask call as
  // a rendering guard, which is cheap and harmless over an already-scoped store.

  return {
    config, settings, items, itemsLoaded, supplies, activityLog, reservations, users,
    maintenanceTickets, vendors, bundles, notificationConfig, audits,
    tasks,
    loading, error, workItemsError,
    loadOlderActivityLog, loadActivityLogSince, loadRecordHistory,
    updateSettings, updateConfig, updateChurchCode, addListEntry, removeListEntry, renameListEntry,
    addItem, updateItem, checkOutItem, returnItem, changeLoanDue, retireItem, unretireItem, markRepair, markRepaired, deleteItem,
    addSupply, updateSupply, useSupply, restockSupply, setSupplyCount, deleteSupply,
    moveItemToSupply, moveSupplyToItem,
    logActivity,
    addReservation, updateReservation, changeReservationStatus,
    updateUser, removeUser,
    addTicket, updateTicket, addTicketComment, updateTicketComment, deleteTicketComment, deleteTicket, addMaintenanceTags,
    addVendor, updateVendor, deleteVendor,
    rooms, addRoom, updateRoom, deleteRoom,
    addBundle, updateBundle, deleteBundle,
    updateNotificationConfig,
    addAudit, updateAudit,
    submitSuggestion, loadSuggestions,
    publicRequests, dismissPublicRequest,
    accessPeople, accessRecords, timeEntries,
    addAccessPerson, updateAccessPerson, archiveAccessPerson,
    addTimeEntry, updateTimeEntry, deleteTimeEntry,
    linkAccessPerson, unlinkAccessPerson,
    addAccessRecord, updateAccessRecord, deleteAccessRecord,
    addPeopleAccessRequirement, removePeopleAccessRequirement,
    addTask, updateTask, deleteTask, addTaskComment, updateTaskComment, deleteTaskComment, addTaskTags,
    loadArchivedTasks, reopenTask,
    taskTemplates, addTaskTemplate, deleteTaskTemplate,
    jobListings, jobAnnouncements,
    addJobListing, addJobListingSeries, updateJobListing, deleteJobListing, updateJobListingSeries, deleteJobListingSeries, deleteJobListingSeriesFrom,
    signUpForJob, withdrawFromJob, updateJobSignupAttendance,
    addJobAnnouncement, updateJobAnnouncement, deleteJobAnnouncement,
    getJobSwapRequests, getMyJobSwapRequest, addJobSwapRequest, deleteJobSwapRequest,
    clearError
  };
}
