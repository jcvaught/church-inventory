import { aiSummaryAllowed } from '../lib/aiConsent.js';
import { useState, useEffect, useContext, useCallback } from 'react';
import { B, f1, f2, inp, btnP, btnS } from '../components/brand/tokens.js';
import { MobileCtx } from '../hooks/useMobile.js';
import { isOwnerEmail } from '../utils/owners.js';
import { Modal } from '../components/primitives/Modal.jsx';
import { FF } from '../components/primitives/FF.jsx';
import { Spinner } from '../components/primitives/Spinner.jsx';
import { useConfirm } from '../components/primitives/ConfirmDialog.jsx';
import { findEntry } from '../lib/settingsLists.js';
import { UndoToast } from '../components/primitives/UndoToast.jsx';
import { EmojiIcon } from '../components/primitives/EmojiIcon.jsx';
import { getPerson, makeRef, expiryStatus } from '../lib/people.js';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { collection, getDocs, doc, setDoc, updateDoc } from 'firebase/firestore';
import { onSnapshotResilient } from '../utils/resilientSnapshot.js';
import { createChangeDetector } from '../lib/stableStringify.js';
import { enablePush, pushSupported } from '../utils/push.js';
import { app, db, storage } from '../firebase.js';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { resizeImageForUpload } from '../utils/imageResize.js';
import * as entitlement from '../lib/entitlement.js';
import { ConnectChatGPTCard, CHATGPT_KEY_UID } from '../components/ConnectChatGPTCard.jsx';

// Manage Spaces form — kept as one constant so every reset site stays in sync.
const EMPTY_ROOM_FORM = { name:'', capacity:'', location:'', description:'', amenities:'', photoUrl:'', approverUids:[], blackoutDates:[], blockedWindows:[], color:'', defaultSetupMinutes:'', defaultTeardownMinutes:'', bookingPolicy:'request' };
const DAY_LABELS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
// Calendar swatch palette — keep in sync with ROOM_PALETTE in ReservationsPage.jsx.
const ROOM_COLOR_SWATCHES = ['#2A7D6E','#0D9488','#7C3AED','#D97706','#2563EB','#DC2626','#DB2777','#65A30D','#0891B2','#9333EA'];

function formatPhoneDisplay(e164) {
  if (!e164) return '';
  const digits = String(e164).replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '1') {
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return String(e164);
}

const NOTIF_EVENTS = [
  ['ticket_assigned', 'Maintenance ticket assigned to me'],
  ['task_assigned', 'Task assigned to me'],
  ['task_mention', "I'm @mentioned on a task"],
  ['reservation_decided', 'My reservation approved or denied'],
  ['shift_waitlist_promoted', "I'm promoted off a shift waitlist"],
];

export function SettingsPage({ store, userProfile, subscription, user, canAdd, deleteAccount }) {
  const { settings, config, users, accessPeople, accessRecords, rooms, items, updateSettings, addListEntry, removeListEntry, renameListEntry, updateConfig, updateChurchCode, updateUser, removeUser, submitSuggestion, loadSuggestions, addRoom, updateRoom, deleteRoom } = store;
  const isMobile = useContext(MobileCtx);
  const [editList, setEditList] = useState(null); // { key, title }
  const [listBusy, setListBusy] = useState(false);
  const [listNote, setListNote] = useState("");
  const [newItem, setNewItem] = useState("");
  const [editingItem, setEditingItem] = useState(null); // original value being edited
  const [editingValue, setEditingValue] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [editCodeMode, setEditCodeMode] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [suggestionText, setSuggestionText] = useState("");
  const [suggestionCategory, setSuggestionCategory] = useState("Feature Request");
  const [suggestionSent, setSuggestionSent] = useState(false);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [allSuggestions, setAllSuggestions] = useState(null);
  const [suggestionFilter, setSuggestionFilter] = useState("All");
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [allChurches, setAllChurches] = useState(null);
  const [loadingChurches, setLoadingChurches] = useState(false);
  const [suppressions, setSuppressions] = useState(null);
  const [loadingSuppressions, setLoadingSuppressions] = useState(false);
  const [togglingSuppressionId, setTogglingSuppressionId] = useState(null);
  const [ownerTab, setOwnerTab] = useState('suggestions');
  // App-wide banner (owner-only) — maintenance / announcement control.
  const [bannerActive, setBannerActive] = useState(false);
  const [bannerType, setBannerType] = useState('info');
  const [bannerMessage, setBannerMessage] = useState('');
  const [bannerSaving, setBannerSaving] = useState(false);
  const [bannerSaved, setBannerSaved] = useState(false);
  // Notification preferences (current user)
  const [notifPrefs, setNotifPrefs] = useState(() => userProfile?.notificationPrefs || {});
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const [pushSupp, setPushSupp] = useState(false);
  useEffect(() => { pushSupported().then(setPushSupp); }, []);
  const prefOn = (type, ch) => (notifPrefs?.[type]?.[ch] !== false);
  async function toggleNotifPref(type, ch) {
    const next = { ...notifPrefs, [type]: { ...(notifPrefs[type] || {}), [ch]: !prefOn(type, ch) } };
    setNotifPrefs(next);
    try { await updateDoc(doc(db, 'users', userProfile.uid), { notificationPrefs: next }); } catch { /* non-fatal */ }
  }
  async function handleEnablePush() {
    setPushBusy(true); setPushMsg('');
    const res = await enablePush(userProfile.uid);
    setPushMsg(res.ok ? 'Push enabled on this device ✓'
      : res.reason === 'denied' ? 'Blocked — allow notifications in your browser settings.'
      : res.reason === 'unsupported' ? "This browser/device doesn't support web push."
      : 'Could not enable push. Try again.');
    setPushBusy(false);
  }
  const [editAccessUser, setEditAccessUser] = useState(null);
  const [editRole, setEditRole] = useState('user');
  const [editHubs, setEditHubs] = useState([]);
  const [editMinistries, setEditMinistries] = useState([]);
  const [savingAccess, setSavingAccess] = useState(false);
  const [inviteHubs, setInviteHubs] = useState(() => []);
  const [inviteLinkCopied, setInviteLinkCopied] = useState(false);
  const [requestLinkCopied, setRequestLinkCopied] = useState(false);
  const [feedUrlCopied, setFeedUrlCopied] = useState(false);
  const [roomFeedCopied, setRoomFeedCopied] = useState(false);
  const [teamHubFilter, setTeamHubFilter] = useState('all');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [undo, setUndo] = useState(null);
  // COH-011: a failed activation change MUST be visible. Silently swallowing it
  // (the convention a few handlers in this file use) would recreate exactly the
  // bug this task fixes — an admin believing someone lost access when they did
  // not.
  const [memberError, setMemberError] = useState('');

  // COH-011: member activation goes through the server, never a direct
  // Firestore write. `updateUser(uid,{active:...})` only ever wrote one field,
  // while the confirm dialog promised the member loses access "immediately" —
  // it did not disable their Auth account, revoke their refresh tokens, or
  // strip a lingering elder claim. The rules now also pin `active`, so a direct
  // write is refused outright. All three paths below (Deactivate, Reactivate,
  // and the Undo toast) share this one function so none can drift back.
  const setMemberActive = useCallback(async (uid, active) => {
    setMemberError('');
    try {
      const fn = httpsCallable(getFunctions(app), 'setMemberActive');
      await fn({ uid, active });
    } catch (err) {
      setMemberError(err?.message || 'Could not update that member. Please try again.');
      throw err;
    }
  }, [app]);
  const { confirm, ConfirmHost } = useConfirm();
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  // Audit 2026-05-24 Phase 3 (item 7): which team-member row's actions
  // popover is open on mobile. `null` = none open.
  const [teamRowMenuFor, setTeamRowMenuFor] = useState(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState("");
  const [showSpacesModal, setShowSpacesModal] = useState(false);
  const [roomForm, setRoomForm] = useState(EMPTY_ROOM_FORM);
  const [roomPhotoFile, setRoomPhotoFile] = useState(null);
  const [editRoomId, setEditRoomId] = useState(null);
  const [savingRoom, setSavingRoom] = useState(false);
  // Blocked-window draft row (day/start/end/label) for the Manage Spaces editor.
  const [windowDraft, setWindowDraft] = useState({ day:'0', start:'', end:'', label:'' });
  const [blackoutDraft, setBlackoutDraft] = useState('');
  const [inviteHubsInitialized, setInviteHubsInitialized] = useState(false);
  const [jobDelegates, setJobDelegates] = useState(() => userProfile?.jobPosterDelegates || []);
  const [savingDelegates, setSavingDelegates] = useState(false);
  const [phoneInput, setPhoneInput] = useState(() => formatPhoneDisplay(userProfile?.phone));
  const [smsEnabled, setSmsEnabled] = useState(() => !!userProfile?.smsRemindersEnabled);
  const [newJobsEnabled, setNewJobsEnabled] = useState(() => !!userProfile?.smsNewJobsEnabled);
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneSaved, setPhoneSaved] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [prevSyncedPhone, setPrevSyncedPhone] = useState(userProfile?.phone);
  const [prevSyncedSms, setPrevSyncedSms] = useState(userProfile?.smsRemindersEnabled);
  const [prevSyncedNewJobs, setPrevSyncedNewJobs] = useState(userProfile?.smsNewJobsEnabled);

  if (prevSyncedPhone !== userProfile?.phone || prevSyncedSms !== userProfile?.smsRemindersEnabled || prevSyncedNewJobs !== userProfile?.smsNewJobsEnabled) {
    setPrevSyncedPhone(userProfile?.phone);
    setPrevSyncedSms(userProfile?.smsRemindersEnabled);
    setPrevSyncedNewJobs(userProfile?.smsNewJobsEnabled);
    setPhoneInput(formatPhoneDisplay(userProfile?.phone));
    setSmsEnabled(!!userProfile?.smsRemindersEnabled);
    setNewJobsEnabled(!!userProfile?.smsNewJobsEnabled);
  }

  const HUB_LABELS = { maintenance: 'Maintenance Hub', insights: 'Insights Hub', coordination: 'Coordination Hub', accountability: 'Accountability Hub', people_access: 'People Access Hub', tasks: 'Tasks Hub', jobs: 'Job Hub' };
  // COH-012 A.4.0b: derived from src/lib/entitlement.js like everywhere else.
  // Before this, Settings read `plan`/`hubs[]` directly and ignored trials, so
  // a trialing church saw none of the hub panels it was entitled to.
  const churchHubs = Object.keys(HUB_LABELS).filter(h => entitlement.hasHub(subscription, h));
  const maxUsers = entitlement.maxUsers(subscription);

  function openEditAccess(u) {
    setEditAccessUser(u);
    setEditRole(u.role || 'user');
    setEditHubs(u.allowedHubs != null ? u.allowedHubs : [...churchHubs]);
    setEditMinistries(u.managedMinistries || []);
  }
  async function handleSaveAccess() {
    setSavingAccess(true);
    const allSelected = churchHubs.length === 0 || churchHubs.every(h => editHubs.includes(h));
    const hubsToSave = allSelected ? null : editHubs;
    await updateUser(editAccessUser.id, {
      role: editRole,
      allowedHubs: hubsToSave,
      managedMinistries: editRole === 'manager' ? editMinistries : [],
    });
    setSavingAccess(false);
    setEditAccessUser(null);
  }

  // Sync inviteHubs default to churchHubs once subscription loads (runs once when churchHubs becomes non-empty)
  useEffect(() => {
    if (!inviteHubsInitialized && churchHubs.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInviteHubsInitialized(true);
      setInviteHubs([...churchHubs]);
    }
  }, [churchHubs, inviteHubsInitialized]);

  const isOwner = isOwnerEmail(user?.email);

  // Load the current global banner into the owner editor (owner only). The
  // snapshot reflects the owner's own saves; while typing (no save yet) no
  // snapshot fires, so in-progress edits aren't clobbered. A reconnect DOES
  // re-deliver the same data, so unchanged snapshots are skipped (2026-10-19).
  useEffect(() => {
    if (!isOwner) return;
    const changed = createChangeDetector();
    const unsub = onSnapshotResilient('settings:banner', doc(db, 'appConfig', 'banner'), (snap) => {
      const d = snap.exists() ? snap.data() : null;
      if (!changed(d)) return;
      setBannerActive(!!d?.active);
      setBannerType(d?.type === 'maintenance' ? 'maintenance' : 'info');
      setBannerMessage(d?.message || '');
    });
    return () => unsub();
  }, [isOwner]);

  async function handleSaveBanner() {
    setBannerSaving(true);
    try {
      await setDoc(doc(db, 'appConfig', 'banner'), {
        active: bannerActive,
        type: bannerType,
        message: bannerMessage.trim(),
        updatedAt: new Date().toISOString(),
        updatedBy: user?.email || '',
      }, { merge: true });
      setBannerSaved(true);
      setTimeout(() => setBannerSaved(false), 3000);
    } catch { /* owner-only tool; write failure is non-fatal */ }
    setBannerSaving(false);
  }

  if (!settings || !config) return <Spinner />;

  // The editor shows the live list, so it can never save back an out-of-date copy.
  const listItems = (editList && settings[editList.key]) || [];
  function openListEditor(key, title) {
    setEditList({ key, title });
    setNewItem("");
    setListNote("");
  }
  async function runListEdit(work) {
    if (listBusy) return false;
    setListBusy(true);
    setListNote("");
    try { return await work(); } finally { setListBusy(false); }
  }
  async function addToList() {
    const entry = newItem.trim();
    if (!entry) return;
    if (findEntry(listItems, entry)) { setListNote(`"${findEntry(listItems, entry)}" is already in the list.`); return; }
    if (await runListEdit(() => addListEntry(editList.key, entry))) setNewItem("");
  }
  async function removeFromList(item) {
    if (await runListEdit(() => removeListEntry(editList.key, item))) setListNote(`"${item}" removed.`);
  }
  async function saveEditingItem() {
    const from = editingItem;
    const trimmed = editingValue.trim();
    if (!trimmed || trimmed === from) { setEditingItem(null); return; }
    const existing = findEntry(listItems, trimmed, from);
    if (existing) {
      if (!await confirm({
        title: `Combine with "${existing}"?`,
        message: `"${existing}" is already in the list. ${editList.key === 'ministries'
          ? `Every item, supply, reservation and person using "${from}" will change to "${existing}", and managers of "${from}" will become managers of "${existing}".`
          : `Every item, supply and space using "${from}" will change to "${existing}".`} "${from}" will be removed. This cannot be undone.`,
        confirmLabel: 'Combine',
      })) return;
    }
    const done = await runListEdit(() => renameListEntry(editList.key, from, trimmed));
    if (!done) return;
    setEditingItem(null);
    setListNote(`"${from}" is now "${done.to}".${done.count ? ` ${done.count} record${done.count === 1 ? '' : 's'} updated.` : ''}`);
  }
  async function handleChangeCode() {
    const code = newCode.trim().toUpperCase();
    if (code.length < 3) return;
    if (!await confirm({
      title: 'Change church code?',
      message: `Change the church code to "${code}"? Anyone using the old code to join will no longer be able to.`,
      confirmLabel: 'Change code',
      danger: true,
    })) return;
    // Phase D / H-02: server-side lookup so we don't need `allow list` on churches.
    try {
      const fn = httpsCallable(getFunctions(), 'lookupChurchByCode');
      const res = await fn({ code });
      if (res.data?.found && res.data.churchId !== userProfile?.churchId) {
        alert(`The code "${code}" is already in use by another church. Please choose a different code.`);
        return;
      }
    } catch (err) {
      console.error('[ChurchOpsHub] lookupChurchByCode failed', err);
      alert('Could not verify the code uniqueness. Please try again.');
      return;
    }
    await updateChurchCode(code);
    setEditCodeMode(false);
    setNewCode("");
  }

  async function handleSubmitSuggestion() {
    if (!suggestionText.trim()) return;
    setSuggestionLoading(true);
    await submitSuggestion(suggestionText.trim(), suggestionCategory, userProfile?.id, userProfile?.name, config?.churchName);
    setSuggestionLoading(false);
    setSuggestionText("");
    setSuggestionSent(true);
    setTimeout(() => setSuggestionSent(false), 4000);
  }

  async function handleLoadSuggestions() {
    setLoadingSuggestions(true);
    const results = await loadSuggestions();
    setAllSuggestions(results);
    setLoadingSuggestions(false);
  }

  async function handleLoadChurches() {
    setLoadingChurches(true);
    try {
      const fn = httpsCallable(getFunctions(app), 'getChurchStats');
      const result = await fn({});
      setAllChurches(result.data.churches);
    } catch {
      setAllChurches([]);
    }
    setLoadingChurches(false);
  }

  // Audit L9: in-app email-suppression management. The emailSuppressions
  // collection is owner-readable per firestore.rules; re-subscribing (set
  // active:false) routes through the setEmailSuppressionActive CF since the
  // collection is Admin-SDK-write-only.
  async function handleLoadSuppressions() {
    setLoadingSuppressions(true);
    try {
      const snap = await getDocs(collection(db, 'emailSuppressions'));
      setSuppressions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch {
      setSuppressions([]);
    }
    setLoadingSuppressions(false);
  }

  async function handleToggleSuppression(docId, nextActive) {
    setTogglingSuppressionId(docId);
    try {
      const fn = httpsCallable(getFunctions(app), 'setEmailSuppressionActive');
      await fn({ docId, active: nextActive });
      setSuppressions(prev => (prev || []).map(s => s.id === docId ? { ...s, active: nextActive } : s));
    } catch {
      // leave state unchanged; the row's button stays available to retry
    }
    setTogglingSuppressionId(null);
  }

  function handleCopyInviteLink() {
    const params = new URLSearchParams({ invite: config.churchCode });
    if (inviteHubs.length > 0) params.set('hubs', inviteHubs.join(','));
    navigator.clipboard.writeText(window.location.origin + '/?' + params.toString()).catch(() => {});
    setInviteLinkCopied(true);
    setTimeout(() => setInviteLinkCopied(false), 2000);
  }

  function handleCopyRequestLink() {
    const params = new URLSearchParams({ request: userProfile.churchId, cn: config?.churchName || '' });
    navigator.clipboard.writeText(window.location.origin + '/?' + params.toString()).catch(() => {});
    setRequestLinkCopied(true);
    setTimeout(() => setRequestLinkCopied(false), 2000);
  }

  const isGoogle = user?.providerData?.[0]?.providerId === 'google.com';

  async function handleDeleteAccount() {
    if (deleteConfirmText !== "DELETE") return;
    setDeleting(true);
    setDeleteError("");
    const res = await deleteAccount(deletePassword);
    if (!res.success) {
      setDeleteError(res.error || "Something went wrong. Please try again.");
      setDeleting(false);
    }
    // On success, auth state change will redirect to login — no cleanup needed
  }

  const isAdmin = userProfile?.role === "admin";
  const isManager = userProfile?.role === "manager";
  // The live profile, as on Reservations: the signed-in copy is read once, so it would show a renamed ministry's old name.
  const managedMinistries = (users || []).find(u => u.id === (userProfile?.id || userProfile?.uid))?.managedMinistries || userProfile?.managedMinistries || [];
  const hasJobsHub = entitlement.hasHub(subscription, 'jobs');
  const hasInsightsHub = entitlement.hasHub(subscription, 'insights');
  const hasPeopleHub = entitlement.hasHub(subscription, 'people_access');
  const userHasJobsAccess = hasJobsHub && (!userProfile?.allowedHubs || userProfile.allowedHubs.includes('jobs'));
  const adminManagerUsers = (users || []).filter(u => ['admin', 'manager'].includes(u.role) && u.id !== userProfile?.uid && u.active !== false);

  async function handleSaveDelegates(next) {
    setSavingDelegates(true);
    try { await updateUser(userProfile.uid, { jobPosterDelegates: next }); setJobDelegates(next); } catch { /* ignore */ }
    setSavingDelegates(false);
  }

  function normalizePhone(raw) {
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 10) return '+1' + digits;
    if (digits.length === 11 && digits[0] === '1') return '+' + digits;
    return null;
  }

  async function handleSavePhone() {
    setPhoneError('');
    const trimmed = phoneInput.trim();
    if (!trimmed) {
      setSavingPhone(true);
      try {
        await updateUser(userProfile.uid, { phone: '', smsRemindersEnabled: false, smsNewJobsEnabled: false });
        setSmsEnabled(false);
        setNewJobsEnabled(false);
        setPhoneSaved(true);
        setTimeout(() => setPhoneSaved(false), 2000);
      } catch { setPhoneError('Failed to save. Try again.'); }
      setSavingPhone(false);
      return;
    }
    const normalized = normalizePhone(trimmed);
    if (!normalized) {
      setPhoneError('Enter a valid US or Canada number (10 digits, e.g. (555) 123-4567).');
      return;
    }
    setSavingPhone(true);
    try {
      await updateUser(userProfile.uid, {
        phone: normalized,
        smsRemindersEnabled: smsEnabled,
        smsNewJobsEnabled: newJobsEnabled,
      });
      setPhoneInput(formatPhoneDisplay(normalized));
      setPhoneSaved(true);
      setTimeout(() => setPhoneSaved(false), 2000);
    } catch { setPhoneError('Failed to save. Try again.'); }
    setSavingPhone(false);
  }

  async function handleRemovePhone() {
    setPhoneError('');
    setSavingPhone(true);
    try {
      await updateUser(userProfile.uid, { phone: '', smsRemindersEnabled: false, smsNewJobsEnabled: false });
      setPhoneInput('');
      setSmsEnabled(false);
      setNewJobsEnabled(false);
      setPhoneSaved(true);
      setTimeout(() => setPhoneSaved(false), 2000);
    } catch { setPhoneError('Failed to remove. Try again.'); }
    setSavingPhone(false);
  }

  // ── People Access helpers (used for My Compliance card + Team badges) ──
  const ACCESS_TYPE_LABELS = { background_check: 'Background Check', key_assignment: 'Key / Fob', certification: 'Certification', custom: 'Custom' };
  const ACCESS_TYPE_ICONS = { background_check: '🔍', key_assignment: '🔑', certification: '🎓', custom: '✅' };

  // F2 resolver context — already-subscribed arrays. getPerson collapses the
  // users↔accessPeople link (accessPerson.userId) so we don't re-hand-roll
  // "is this user a tracked person?" / its compliance windows here.
  const peopleCtx = { users, accessPeople, accessRecords };

  // 🔴 if any compliance record has lapsed, 🟡 if any expires within 30 days.
  // (complianceStatus.expiringSoon = critical[≤7d] ∪ warning[≤30d], not expired.)
  function getUserComplianceBadge(userId) {
    const person = getPerson(makeRef('user', userId), peopleCtx);
    if (!person || person.active === false) return null;
    const cs = person.complianceStatus;
    if (!cs) return null;
    if (cs.expired.length > 0) return '🔴';
    if (cs.expiringSoon.length > 0) return '🟡';
    return null;
  }
  const listCard = (key, title, icon) => {
    const items = settings[key] || [];
    return (
      <div style={{ background:B.white, borderRadius:14, padding:"20px 22px", border:"1px solid "+B.sand, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
          <h3 style={{ margin:0, fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}><EmojiIcon emoji={icon} decorative /> {title}</h3>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <span style={{ fontSize:13, color:B.textLight }}>{items.length} items</span>
            {(isAdmin || isManager) && <button onClick={() => openListEditor(key, title)} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>Edit</button>}
          </div>
        </div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
          {items.slice(0, 12).map(item => (
            <span key={item} style={{ padding:"4px 12px", borderRadius:20, background:B.warmGray, fontSize:12, color:B.textMid, fontFamily:f1, fontWeight:500 }}>{item}</span>
          ))}
          {items.length > 12 && <span style={{ padding:"4px 12px", fontSize:12, color:B.textLight }}>+{items.length - 12} more</span>}
        </div>
      </div>
    );
  };

  const isTrialing = entitlement.inTrialWindow(subscription);
  const trialDaysLeft = entitlement.trialDaysRemaining(subscription);
  const planLabel = entitlement.planLabel(subscription);
  const entitlementState = entitlement.entitlementState(subscription);
  const isEntitled = entitlement.isEntitled(subscription);
  const hasStripeCustomer = !!subscription?.stripeCustomerId;

  async function handleCheckout(item) {
    setBillingError("");
    setBillingLoading(true);
    try {
      const fns = getFunctions(app);
      const createSession = httpsCallable(fns, 'createCheckoutSession');
      const { data } = await createSession({
        item,
        successUrl: window.location.href,
        cancelUrl: window.location.href,
      });
      window.location.href = data.url;
    } catch (err) {
      setBillingError((err.message || 'Failed to start checkout.') + ' If this keeps happening, contact jcvaught@gmail.com.');
      setBillingLoading(false);
    }
  }

  async function handleManageBilling() {
    setBillingError("");
    setBillingLoading(true);
    try {
      const fns = getFunctions(app);
      const createPortal = httpsCallable(fns, 'createPortalSession');
      const { data } = await createPortal({ returnUrl: window.location.href });
      window.location.href = data.url;
    } catch (err) {
      setBillingError((err.message || 'Failed to open billing portal.') + ' If this keeps happening, contact jcvaught@gmail.com.');
      setBillingLoading(false);
    }
  }

  return (
    <div>
      <h2 style={{ fontFamily:f1, fontSize:22, fontWeight:700, color:B.navy, margin:"0 0 20px" }}>Settings</h2>

      {/* My Profile — visible to all users */}
      <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <h3 style={{ margin:"0 0 16px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>My Profile</h3>
        <div style={{ display:"flex", gap:24, flexWrap:"wrap", alignItems:"flex-start" }}>
          <div>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:3 }}>Name</div>
            <div style={{ fontSize:15, fontWeight:600 }}>{userProfile?.name}</div>
          </div>
          <div>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:3 }}>Email</div>
            <div style={{ fontSize:15 }}>{user?.email}</div>
          </div>
          <div>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:3 }}>Role</div>
            <span style={{ padding:"3px 10px", borderRadius:20, fontSize:13, fontWeight:600, fontFamily:f1,
              background: isAdmin ? B.goldLight : isManager ? B.tealPale : B.warmGray,
              color: isAdmin ? "#96750E" : isManager ? B.teal : B.textMid }}>
              {userProfile?.role || "user"}
            </span>
          </div>
          {isManager && managedMinistries.length > 0 && (
            <div>
              <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:3 }}>Managed Ministries</div>
              <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                {managedMinistries.map(m => (
                  <span key={m} style={{ padding:"2px 10px", borderRadius:20, background:B.tealPale, color:B.teal, fontSize:12, fontWeight:600, fontFamily:f1 }}>{m}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* COH-016 — Connect ChatGPT. Owner uid only; the server allowlist is the real gate. */}
      {user?.uid === CHATGPT_KEY_UID && <ConnectChatGPTCard />}

      {/* Notifications — Audit 2026-05-24 Phase 3 (item 5): broken out from
          the My Profile card so the page reads as Identity / Notifications /
          Compliance instead of one wall of mixed concerns. Only renders if
          the user actually has anything to configure (Jobs Hub delegate
          slots or SMS reminders gated on Jobs Hub access). */}
      {(((isAdmin || isManager) && hasJobsHub) || userHasJobsAccess) && (
        <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
          <h3 style={{ margin:"0 0 16px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Notifications</h3>

          {/* Job Hub Delegates — admin/manager with Jobs hub */}
          {(isAdmin || isManager) && hasJobsHub && (
            <div style={{ width:'100%' }}>
              <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:'uppercase', letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>Job Hub Report Delegates</div>
              <div style={{ fontSize:13, color:B.textMid, fontFamily:f2, marginBottom:10 }}>
                These users receive the same emails you do when someone else removes a signup from a job you posted, or cancels it.
              </div>
              {adminManagerUsers.length === 0 ? (
                <div style={{ fontSize:13, color:B.textLight, fontFamily:f2 }}>No other admins or managers in your church.</div>
              ) : (
                <div style={{ display:'flex', flexWrap:'wrap', gap:8 }}>
                  {adminManagerUsers.map(u => {
                    const sel = jobDelegates.some(d => d.uid === u.id);
                    return (
                      <button key={u.id}
                        disabled={savingDelegates || (!sel && jobDelegates.length >= 5)}
                        onClick={() => {
                          const next = sel
                            ? jobDelegates.filter(d => d.uid !== u.id)
                            : [...jobDelegates, { uid: u.id, name: u.name }];
                          handleSaveDelegates(next);
                        }}
                        style={{ padding:'5px 12px', borderRadius:20, fontSize:13, fontFamily:f1, fontWeight:600, cursor:'pointer',
                          border:'1px solid '+(sel ? B.teal : B.sand),
                          background: sel ? B.tealPale : B.white,
                          color: sel ? B.teal : B.textMid,
                          opacity: (savingDelegates || (!sel && jobDelegates.length >= 5)) ? 0.5 : 1 }}>
                        {sel ? '✓ ' : ''}{u.name}
                      </button>
                    );
                  })}
                </div>
              )}
              {jobDelegates.length >= 5 && <div style={{ fontSize:12, color:B.textLight, marginTop:6, fontFamily:f2 }}>Maximum 5 delegates.</div>}
            </div>
          )}

          {/* SMS Reminders — visible to any user who has Jobs Hub access */}
          {userHasJobsAccess && (
            <div style={{ marginTop:((isAdmin || isManager) && hasJobsHub) ? 16 : 0, paddingTop:((isAdmin || isManager) && hasJobsHub) ? 16 : 0, borderTop:((isAdmin || isManager) && hasJobsHub) ? '1px solid '+B.sand : 'none', width:'100%' }}>
              <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:'uppercase', letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>SMS Job Texts</div>
            <div style={{ fontSize:13, color:B.textMid, fontFamily:f2, marginBottom:10 }}>
              Get a text reminder the morning of shifts you're signed up for, and/or a once-daily summary of newly posted shifts at your church. Choose which below.
            </div>
            {/* S-6: gate SMS opt-in on a verified email so TCPA consent is
                tied to an identity we know the user controls. */}
            {!user?.emailVerified ? (
              <div style={{ fontSize:13, color:B.textMid, background:B.warmGray, borderRadius:10, padding:'12px 14px', fontFamily:f2, lineHeight:1.5 }}>
                Verify your email first to enable SMS texts. Check your inbox for a verification link, or use the resend button in the banner at the top of the page.
              </div>
            ) : (
              <>
                <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
                  <input
                    type="tel"
                    placeholder="(555) 555-5555"
                    value={phoneInput}
                    onChange={e => { setPhoneInput(e.target.value); if (phoneError) setPhoneError(''); }}
                    aria-label="Phone number for SMS job texts"
                    aria-invalid={!!phoneError}
                    aria-describedby={phoneError ? 'sms-phone-error' : undefined}
                    style={{ ...inp, width:160, fontSize:14, borderColor: phoneError ? B.red : undefined }}
                  />
                  <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:13, fontFamily:f2, color:B.textMid, cursor:'pointer' }}>
                    <input
                      type="checkbox"
                      checked={smsEnabled}
                      disabled={!phoneInput.trim()}
                      onChange={e => setSmsEnabled(e.target.checked)}
                      style={{ accentColor:B.teal, width:15, height:15 }}
                    />
                    Shift reminders
                  </label>
                  <label style={{ display:'flex', alignItems:'center', gap:6, fontSize:13, fontFamily:f2, color:B.textMid, cursor:'pointer' }}>
                    <input
                      type="checkbox"
                      checked={newJobsEnabled}
                      disabled={!phoneInput.trim()}
                      onChange={e => setNewJobsEnabled(e.target.checked)}
                      style={{ accentColor:B.teal, width:15, height:15 }}
                    />
                    New-shift alerts
                  </label>
                  <button
                    onClick={handleSavePhone}
                    disabled={savingPhone}
                    style={{ ...btnP, padding:'7px 18px', fontSize:13, opacity:savingPhone?0.6:1 }}
                  >
                    {phoneSaved ? 'Saved!' : savingPhone ? 'Saving…' : 'Save'}
                  </button>
                  {userProfile?.phone && (
                    <button
                      onClick={handleRemovePhone}
                      disabled={savingPhone}
                      style={{ ...btnS, padding:'7px 14px', fontSize:13, opacity:savingPhone?0.6:1 }}
                    >
                      Remove
                    </button>
                  )}
                </div>
                {phoneError && (
                  <div id="sms-phone-error" role="alert" style={{ fontSize:12, color:B.red, marginTop:6, fontFamily:f2 }}>{phoneError}</div>
                )}
                <div style={{ fontSize:11, color:B.textLight, marginTop:8, fontFamily:f2, maxWidth:480 }}>
                  By providing your phone number and enabling either option, you consent to receive automated text messages from ChurchOpsHub for the options you check: shift reminders (the morning of shifts you signed up for) and/or new-shift alerts (a once-daily summary of newly posted shifts at your church). US and Canada numbers only. Message and data rates may apply. Message frequency varies (typically 1-7 messages per week). Reply STOP to unsubscribe or HELP for help.
                </div>
              </>
            )}
          </div>
        )}
        </div>
      )}

      {/* My Compliance — visible if this user is linked to an accessPerson */}
      {(() => {
        const me = getPerson(makeRef('user', userProfile.uid), peopleCtx);
        const myIds = me?.linkedTrackedIds || [];
        if (myIds.length === 0) return null;
        const myRecords = (accessRecords || [])
          .filter(r => myIds.includes(r.personId)) // all of this user's tracked docs, not just one
          .sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || ''));
        return (
          <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
            <h3 style={{ margin:"0 0 16px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>My Compliance</h3>
            {myRecords.length === 0 ? (
              <p style={{ color:B.textLight, fontSize:14, margin:0 }}>No compliance records on file.</p>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                {myRecords.map(r => {
                  const es = expiryStatus(r.expiryDate, new Date());
                  const expiringSoon = es === 'warning' || es === 'critical';
                  return (
                    <div key={r._docId} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 12px", borderRadius:10, background:B.warmGray }}>
                      <EmojiIcon emoji={ACCESS_TYPE_ICONS[r.type] || '✅'} decorative style={{ fontSize:18 }} />
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ fontWeight:600, fontSize:13, fontFamily:f1, color:B.navy }}>
                          {ACCESS_TYPE_LABELS[r.type] || r.type}
                          {r.certType ? ` — ${r.certType}` : ''}
                          {r.requirementName ? ` — ${r.requirementName}` : ''}
                          {r.keyIdentifier ? ` — ${r.keyIdentifier}` : ''}
                        </div>
                        <div style={{ fontSize:12, color:B.textMid }}>
                          Completed {r.completedDate}
                          {r.expiryDate && (
                            <span style={{ color: es === 'expired' ? B.red : expiringSoon ? '#92400E' : B.textMid }}>
                              {' '}· Expires {r.expiryDate}
                              {es === 'expired' && <> <EmojiIcon emoji="🔴" label="Expired" /></>}
                              {expiringSoon && <> <EmojiIcon emoji="🟡" label="Expires within 30 days" /></>}
                            </span>
                          )}
                          {r.type === 'key_assignment' && !r.returnedDate && <span style={{ color:B.gold }}> · Key not returned</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Church Settings — admin only. Timezone drives when scheduled
          reminders/digests go out (job reminders, new-jobs digest, weekly task
          digest all fire at their target hour in THIS timezone). */}
      {isAdmin && (
        <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
          <h3 style={{ margin:"0 0 16px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Church Settings</h3>
          <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:'uppercase', letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>Timezone</div>
          <div style={{ fontSize:13, color:B.textMid, fontFamily:f2, marginBottom:10 }}>
            Scheduled emails and texts (shift reminders at 8am, the new-jobs digest at noon, the weekly task digest Monday at 8am) go out at these times in your church's timezone.
          </div>
          <select
            value={settings?.timeZone ?? 'America/Chicago'}
            onChange={(e) => updateSettings({ timeZone: e.target.value })}
            style={{ ...inp, maxWidth:340 }}>
            {[
              { v:'America/New_York',    label:'Eastern (New York)' },
              { v:'America/Chicago',     label:'Central (Chicago)' },
              { v:'America/Denver',      label:'Mountain (Denver)' },
              { v:'America/Phoenix',     label:'Arizona — no DST (Phoenix)' },
              { v:'America/Los_Angeles', label:'Pacific (Los Angeles)' },
              { v:'America/Anchorage',   label:'Alaska (Anchorage)' },
              { v:'Pacific/Honolulu',    label:'Hawaii (Honolulu)' },
            ].map(tz => <option key={tz.v} value={tz.v}>{tz.label}</option>)}
          </select>

          <div style={{ marginTop:22, paddingTop:18, borderTop:'1px solid '+B.sand }}>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:'uppercase', letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>Reservations</div>
            <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer', fontSize:14, fontFamily:f2, color:B.textDark }}>
              <input type="checkbox" style={{ marginTop:2, width:16, height:16, cursor:'pointer', accentColor:B.teal }}
                checked={settings?.reservationAutoApprove === true}
                onChange={(e) => updateSettings({ reservationAutoApprove: e.target.checked })} />
              <span>
                <strong>Auto-approve bookings by admins &amp; managers</strong>
                <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>When on, a reservation made by an admin or manager (or a space's designated approver) is approved instantly instead of waiting in Pending. Conflicts and space availability are still enforced. Regular members still request approval. You can also make an individual space "Open" in Manage Spaces.</div>
              </span>
            </label>
          </div>

          <div style={{ marginTop:22, paddingTop:18, borderTop:'1px solid '+B.sand }}>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:'uppercase', letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>AI Summaries</div>
            <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer', fontSize:14, fontFamily:f2, color:B.textDark }}>
              <input type="checkbox" style={{ marginTop:3 }}
                checked={aiSummaryAllowed(settings)}
                onChange={(e) => updateSettings(e.target.checked ? { aiSummaryEnabled: true } : { aiSummaryEnabled: false, attentionDigestEnabled: false })} />
              <span><strong>Allow AI summaries</strong> — shows &ldquo;What needs attention this week&rdquo; on admins&rsquo; dashboards. Flagged records, which can include people&rsquo;s names, are sent to Anthropic (Claude) to write it. Turning this off also stops the weekly email version.</span>
            </label>
          </div>

          <div style={{ marginTop:22, paddingTop:18, borderTop:'1px solid '+B.sand }}>
              <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:'uppercase', letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>Weekly Email Digests</div>
              <div style={{ fontSize:13, color:B.textMid, fontFamily:f2, marginBottom:12 }}>
                Emailed to admins every Monday morning (your church's timezone). Sent only when there's something to report.
              </div>
              <label style={{ display:'flex', alignItems:'flex-start', gap:10, marginBottom:10, cursor:'pointer', fontSize:14, fontFamily:f2, color:B.textDark }}>
                <input type="checkbox" style={{ marginTop:3 }}
                  checked={settings?.attentionDigestEnabled === true && aiSummaryAllowed(settings)}
                  onChange={(e) => updateSettings(e.target.checked
                    ? { attentionDigestEnabled: true, aiSummaryEnabled: true }
                    // Keep the dashboard summary as it was; only the email stops.
                    : { attentionDigestEnabled: false, aiSummaryEnabled: aiSummaryAllowed(settings) })} />
                <span><strong>What needs attention this week</strong> — an AI summary across overdue work, expiring compliance, low stock, unfilled shifts, and contractor schedule/payments. Turning this on also allows AI summaries.</span>
              </label>
              {hasInsightsHub && (
                <label style={{ display:'flex', alignItems:'flex-start', gap:10, marginBottom:10, cursor:'pointer', fontSize:14, fontFamily:f2, color:B.textDark }}>
                  <input type="checkbox" style={{ marginTop:3 }}
                    checked={settings?.insightsDigestEnabled === true}
                    onChange={(e) => updateSettings({ insightsDigestEnabled: e.target.checked })} />
                  <span><strong>Insights digest</strong> — warranty alerts, supplies running low, and your most-used items.</span>
                </label>
              )}
              {hasPeopleHub && (
                <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer', fontSize:14, fontFamily:f2, color:B.textDark }}>
                  <input type="checkbox" style={{ marginTop:3 }}
                    checked={settings?.complianceDigestEnabled === true}
                    onChange={(e) => updateSettings({ complianceDigestEnabled: e.target.checked })} />
                  <span><strong>Compliance expiry digest</strong> — background checks, certifications, and key assignments expiring soon.</span>
                </label>
              )}
            </div>

          {hasJobsHub && (
            <div style={{ marginTop:22, paddingTop:18, borderTop:'1px solid '+B.sand }}>
              <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:'uppercase', letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>Daily Job Alerts</div>
              <div style={{ fontSize:13, color:B.textMid, fontFamily:f2, marginBottom:12 }}>
                Emailed to admins at 7am (your church's timezone). Sent only on days that need attention.
              </div>
              <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer', fontSize:14, fontFamily:f2, color:B.textDark }}>
                <input type="checkbox" style={{ marginTop:3 }}
                  checked={settings?.emptyJobAlertEnabled === true}
                  onChange={(e) => updateSettings({ emptyJobAlertEnabled: e.target.checked })} />
                <span><strong>Understaffed job alert</strong> — a morning heads-up listing any jobs scheduled for that day that aren't fully staffed yet (empty or only partly filled).</span>
              </label>
            </div>
          )}
        </div>
      )}

      {/* Calendar Feed — admin only. Read-only ICS subscribe URL for shifts,
          reservations, and maintenance. Token-protected + rotatable. */}
      {isAdmin && (() => {
        const churchId = userProfile?.churchId;
        const feedToken = settings?.feedToken;
        const feedUrl = feedToken && churchId
          ? `https://us-central1-church-inventory-9615c.cloudfunctions.net/icsCalendarFeed?churchId=${encodeURIComponent(churchId)}&token=${encodeURIComponent(feedToken)}`
          : '';
        const gcalUrl = feedUrl
          ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feedUrl.replace(/^https?:\/\//, 'webcal://'))}`
          : '';
        const genToken = () => {
          const t = (window.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2)));
          updateSettings({ feedToken: t });
        };
        return (
          <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
            <h3 style={{ margin:"0 0 16px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Calendar Feed</h3>
            <div style={{ fontSize:13, color:B.textMid, fontFamily:f2, marginBottom:14 }}>
              Subscribe to your church's shifts, reservations, and maintenance in Google Calendar, Apple Calendar, or Outlook. In Google Calendar: <strong>Other calendars → + → From URL</strong>, then paste this link. It updates automatically and is read-only.
            </div>
            {!feedUrl ? (
              <button onClick={genToken} style={{ ...btnP, fontSize:13, padding:"9px 18px" }}>
                <EmojiIcon emoji="📅" decorative /> Generate feed link
              </button>
            ) : (
              <>
                <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center", marginBottom:10 }}>
                  <input readOnly value={feedUrl} onFocus={(e)=>e.target.select()}
                    style={{ ...inp, flex:"1 1 320px", fontFamily:"monospace", fontSize:12 }} />
                  <button
                    onClick={()=>{ navigator.clipboard.writeText(feedUrl).catch(()=>{}); setFeedUrlCopied(true); setTimeout(()=>setFeedUrlCopied(false), 2000); }}
                    style={{ ...btnS, fontSize:13, padding:"9px 16px", color:feedUrlCopied?B.teal:undefined }}>
                    {feedUrlCopied ? "Copied!" : "Copy"}
                  </button>
                </div>
                <div style={{ display:"flex", gap:14, alignItems:"center", flexWrap:"wrap" }}>
                  <a href={gcalUrl} target="_blank" rel="noopener noreferrer" style={{ ...btnP, fontSize:13, padding:"9px 16px", textDecoration:"none", display:"inline-flex", alignItems:"center", gap:6 }}>
                    <EmojiIcon emoji="📅" decorative /> Add to Google Calendar
                  </a>
                  <button onClick={genToken} style={{ background:"none", border:"none", color:B.textMid, cursor:"pointer", fontSize:12, fontFamily:f1, fontWeight:600, padding:0 }}>
                    Rotate link (revokes the old one)
                  </button>
                </div>
                <div style={{ fontSize:12, color:B.textLight, fontFamily:f2, marginTop:12, lineHeight:1.5 }}>
                  Heads up: Google and Apple poll subscribed calendar links on their own schedule — usually a few hours, occasionally up to a day — so new bookings may take a while to appear there. For an up-to-the-minute view, use ChurchOpsHub directly; the calendar feed is a convenient mirror.
                </div>
              </>
            )}
          </div>
        );
      })()}

      {/* Job Hub Settings — admin only, gated on jobs hub */}
      {isAdmin && hasJobsHub && (
        <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
          <h3 style={{ margin:"0 0 16px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Job Hub Settings</h3>
          <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:'uppercase', letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>Display Roster To</div>
          <div style={{ fontSize:13, color:B.textMid, fontFamily:f2, marginBottom:10 }}>Controls who can see the names signed up for a job. Spot counts are always visible to all.</div>
          {[
            { v:'admin', label:'Admins & Managers only' },
            { v:'signups', label:'Anyone signed up for that job' },
            { v:'all', label:'All church members' },
          ].map(opt => (
            <label key={opt.v} style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8, cursor:'pointer', fontSize:14, fontFamily:f2, color:B.textDark }}>
              <input type="radio" name="rosterVis" value={opt.v}
                checked={(settings?.jobsRosterVisibility ?? 'signups') === opt.v}
                onChange={() => updateSettings({ jobsRosterVisibility: opt.v })} />
              {opt.label}
            </label>
          ))}
        </div>
      )}

      {/* Subscription & Billing */}
      <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
          <h3 style={{ margin:0, fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Subscription & Billing</h3>
          {isAdmin && (
            <div style={{ display:"flex", gap:8 }}>
              {hasStripeCustomer && (
                <button onClick={handleManageBilling} disabled={billingLoading} style={{ ...btnS, padding:"6px 14px", fontSize:12 }}>
                  {billingLoading ? "..." : "Manage Billing"}
                </button>
              )}
              {entitlementState !== 'grandfathered' && entitlementState !== 'paid' && (
                <button onClick={() => setShowUpgradeModal(true)} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>
                  Subscribe
                </button>
              )}
            </div>
          )}
        </div>
        <div style={{ display:"flex", gap:24, flexWrap:"wrap" }}>
          <div>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:3 }}>Current Plan</div>
            <div style={{ fontSize:15, fontWeight:700, color:B.navy }}>{planLabel}</div>
          </div>
          <div>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:3 }}>Status</div>
            <div style={{ fontSize:15, fontWeight:600, color: isEntitled ? B.teal : B.red }}>
              {isTrialing
                ? `Trial — ${trialDaysLeft} day${trialDaysLeft !== 1 ? 's' : ''} left`
                : entitlementState === 'grandfathered' ? 'Included'
                : entitlementState === 'paid' ? (subscription?.status === 'past_due' ? 'Payment past due' : 'Active')
                : subscription?.status === 'canceled' ? 'Canceled' : 'Trial ended'}
            </div>
          </div>
        </div>
        {billingError && <p style={{ color:B.red, fontSize:13, marginTop:10, marginBottom:0 }}>{billingError}</p>}
        {isTrialing && (
          <div style={{ background: trialDaysLeft <= 7 ? '#FFF1F2' : '#F0FDF4', border:`1px solid ${trialDaysLeft <= 7 ? '#FECACA' : '#BBF7D0'}`, borderRadius:8, padding:"10px 14px", marginTop:12 }}>
            <p style={{ margin:0, fontSize:13, color: trialDaysLeft <= 7 ? '#B91C1C' : '#166534' }}>
              Everything is included for your first {entitlement.TRIAL_DAYS} days.{' '}
              After that, ChurchOpsHub is ${entitlement.PRICE.monthly}/month or ${entitlement.PRICE.annual}/year for everything — until you subscribe you can finish what you started, but not add anything new.{' '}
              {isAdmin && <button onClick={() => setShowUpgradeModal(true)} style={{ background:"none", border:"none", padding:0, color: trialDaysLeft <= 7 ? '#B91C1C' : B.teal, fontWeight:600, fontSize:13, cursor:"pointer" }}>Subscribe now →</button>}
            </p>
          </div>
        )}
        {entitlementState === 'lapsed' && (
          <div style={{ background:B.goldLight, border:`1px solid ${B.gold}`, borderRadius:8, padding:"10px 14px", marginTop:12 }}>
            <p style={{ margin:0, fontSize:13, color:'#7A5800' }}>
              Your 90 days are up. You can finish what you started — return items, complete tasks, close reservations — but not add anything new until you subscribe: ${entitlement.PRICE.monthly}/month or ${entitlement.PRICE.annual}/year for everything.{' '}
              {isAdmin && <button onClick={() => setShowUpgradeModal(true)} style={{ background:"none", border:"none", padding:0, color:'#7A5800', fontWeight:700, fontSize:13, cursor:"pointer", textDecoration:'underline' }}>Subscribe →</button>}
            </p>
          </div>
        )}
      </div>

      {/* Church Info */}
      <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <h3 style={{ margin:"0 0 16px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Church Info</h3>
        <div style={{ display:"flex", gap:20, flexWrap:"wrap", alignItems:"center" }}>
          <div>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:3 }}>Church Name</div>
            <div style={{ fontSize:16, fontWeight:600 }}>{config.churchName}</div>
          </div>
          <div>
            <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:3 }}>Church Code</div>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              {editCodeMode ? (
                <>
                  <input style={{...inp, width:150, fontFamily:"monospace", letterSpacing:2, textTransform:"uppercase", padding:"7px 12px"}} value={newCode} onChange={e=>setNewCode(e.target.value.toUpperCase())} placeholder="NEW CODE"/>
                  <button onClick={handleChangeCode} style={{...btnP, padding:"7px 14px", fontSize:12}}>Save</button>
                  <button onClick={()=>setEditCodeMode(false)} style={{...btnS, padding:"7px 14px", fontSize:12}}>Cancel</button>
                </>
              ) : (
                <>
                  <span style={{ fontSize:16, fontWeight:700, fontFamily:"monospace", letterSpacing:2, color: showCode ? B.navy : B.textLight }}>
                    {showCode ? config.churchCode : "••••••••"}
                  </span>
                  <button onClick={()=>setShowCode(!showCode)} style={{ background:"none", border:"none", color:B.teal, cursor:"pointer", fontSize:12, fontFamily:f1, fontWeight:600 }}>
                    {showCode ? "Hide" : "Show"}
                  </button>
                  <button onClick={()=>{ navigator.clipboard.writeText(config.churchCode||"").catch(()=>{}); setCodeCopied(true); setTimeout(()=>setCodeCopied(false), 2000); }} style={{ background:"none", border:"none", color:codeCopied?B.teal:B.textMid, cursor:"pointer", fontSize:12, fontFamily:f1, fontWeight:600 }}>
                    {codeCopied ? "Copied!" : "Copy"}
                  </button>
                  {userProfile?.role === "admin" && (
                    <button onClick={()=>{setEditCodeMode(true);setNewCode(config.churchCode||"");}} style={{ background:"none", border:"none", color:B.teal, cursor:"pointer", fontSize:12, fontFamily:f1, fontWeight:600 }}>Change</button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Managed Lists */}
      <div style={{ display:"grid", gap:16, marginBottom:20 }}>
        {listCard("locations", "Locations", "📍")}
        {listCard("ministries", "Ministries", "⛪")}
        {listCard("tags", "Tags", "🏷️")}
      </div>

      {/* Spaces / Rooms */}
      {(isAdmin || isManager) && (
        <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, boxShadow:"0 1px 3px rgba(27,42,74,0.06)", marginBottom:20 }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:4 }}>
            <div>
              <h3 style={{ margin:0, fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>🏛️ Spaces</h3>
              <p style={{ margin:"4px 0 0", fontSize:13, color:B.textLight }}>Define rooms and spaces your team can reserve.</p>
            </div>
            <button onClick={() => setShowSpacesModal(true)} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>Manage Spaces</button>
          </div>
          {(rooms || []).filter(r => r.active !== false).length > 0 ? (
            <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginTop:14 }}>
              {(rooms || []).filter(r => r.active !== false).map(r => (
                <span key={r._docId} style={{ fontSize:13, padding:"4px 12px", borderRadius:20, background:B.warmGray, color:B.textDark, fontFamily:f1, fontWeight:500 }}>
                  {r.name}{r.capacity ? ` (cap. ${r.capacity})` : ''}
                </span>
              ))}
            </div>
          ) : (
            <p style={{ margin:"12px 0 0", fontSize:13, color:B.textLight }}>No spaces defined yet.</p>
          )}
        </div>
      )}

      {/* Team Members — admin only */}
      {isAdmin && (() => {
        const userHasHubAccess = (u, hub) => {
          if (u.role === 'admin') return true;
          if (u.allowedHubs == null) return true;
          return u.allowedHubs.includes(hub);
        };
        const filteredUsers = teamHubFilter === 'all' ? users : users.filter(u => userHasHubAccess(u, teamHubFilter));
        return (
        <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12, gap:12, flexWrap:"wrap" }}>
          <h3 style={{ margin:0, fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Team Members</h3>
          <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
            {churchHubs.length > 0 && (
              <select
                value={teamHubFilter}
                onChange={e => setTeamHubFilter(e.target.value)}
                aria-label="Filter team members by hub access"
                style={{ ...inp, padding:"6px 10px", fontSize:13, cursor:"pointer", width:"auto" }}>
                <option value="all">All hubs</option>
                {churchHubs.map(hub => (
                  <option key={hub} value={hub}>{HUB_LABELS[hub] || hub}</option>
                ))}
              </select>
            )}
            <span style={{ fontSize:13, fontWeight:600, color: maxUsers && users.length >= maxUsers ? B.red : B.textLight }}>
              {teamHubFilter === 'all'
                ? `${users.length}${maxUsers ? ` / ${maxUsers}` : ''} member${users.length !== 1 ? 's' : ''}`
                : `${filteredUsers.length} of ${users.length} member${users.length !== 1 ? 's' : ''}`}
            </span>
          </div>
        </div>
        {isAdmin && !canAdd && (
          <div style={{ background:B.goldLight, border:"1px solid "+B.gold, borderRadius:10, padding:"12px 16px", marginBottom:16, display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, flexWrap:"wrap" }}>
            <div>
              <div style={{ fontFamily:f1, fontWeight:700, fontSize:14, color:"#7A5800" }}>Adding members is paused</div>
              <div style={{ fontSize:13, color:"#96750E", marginTop:2 }}>Your 90 days are up — subscribe to keep adding people. There is no member limit on the plan.</div>
            </div>
            <button onClick={() => setShowUpgradeModal(true)} style={{ ...btnP, padding:"7px 16px", fontSize:12, whiteSpace:"nowrap" }}>Subscribe</button>
          </div>
        )}
        {memberError && (
          <div role="alert" style={{ background:B.redPale, border:'1px solid #FECACA', borderRadius:10, padding:'10px 14px', marginBottom:10, fontSize:13, color:B.textDark, fontFamily:f1 }}>
            {memberError}
          </div>
        )}
        {users.length === 0 ? <p style={{ color:B.textLight, fontSize:14 }}>No team members yet.</p> :
         filteredUsers.length === 0 ? <p style={{ color:B.textLight, fontSize:14 }}>No team members have access to {HUB_LABELS[teamHubFilter] || teamHubFilter}.</p> :
          <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
            {filteredUsers.map(u => {
              // Audit 2026-05-24 Phase 3 (item 7): on mobile, collapse the 3
              // row actions into a ⋮ popover. Identical button list either
              // way — only the rendering wrapper changes.
              const canActOnRow = isAdmin && u.id !== userProfile.id;
              const handleDeactivate = async () => {
                const ok = await confirm({
                  title: 'Deactivate team member?',
                  message: `${u.name} will lose access to the app immediately. You can reactivate them at any time.`,
                  confirmLabel: 'Deactivate',
                  danger: true,
                });
                if (!ok) return;
                try { await setMemberActive(u.id, false); } catch { return; }
                setUndo({
                  message: `${u.name} deactivated.`,
                  onUndo: () => setMemberActive(u.id, true).catch(() => {}),
                });
              };
              const handleRemove = async () => {
                const ok = await confirm({
                  title: 'Remove team member?',
                  message: <>Permanently remove <strong>{u.name}</strong> from your church. They will lose access immediately and this cannot be undone — you'd need to invite them again.</>,
                  confirmLabel: 'Remove',
                  danger: true,
                  typeToConfirm: u.name,
                });
                if (!ok) return;
                await removeUser(u.id);
              };
              const rowActions = [
                { key:'edit', label:'Edit Access', onClick:() => openEditAccess(u), style:{} },
                u.active
                  ? { key:'deact', label:'Deactivate', onClick:handleDeactivate, style:{ color:B.red, borderColor:"#FECACA" } }
                  : { key:'react', label:'Reactivate', onClick:() => setMemberActive(u.id, true).catch(() => {}), style:{ color:B.teal, borderColor:B.tealPale } },
                { key:'remove', label:'Remove', onClick:handleRemove, style:{ color:B.red, borderColor:"#FECACA" } },
              ];
              const menuOpen = teamRowMenuFor === u.id;
              return (
              <div key={u.id} style={{ padding:"12px 14px", borderRadius:10, background:B.warmGray, position:"relative" }}>
                <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:8 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, minWidth:0 }}>
                    <div style={{ width:34, height:34, borderRadius:10, background:B.teal, display:"flex", alignItems:"center", justifyContent:"center", color:B.white, fontWeight:700, fontSize:13, fontFamily:f1, flexShrink:0 }}>{(name => { const p = (name||'?').trim().split(/\s+/); return p.length > 1 ? (p[0][0]+p[p.length-1][0]).toUpperCase() : p[0][0].toUpperCase(); })(u.name)}</div>
                    <div style={{ minWidth:0 }}>
                      <div style={{ fontWeight:600, fontSize:14, display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
                        {u.name}
                        <span style={{ padding:"2px 8px", borderRadius:20, fontSize:11, fontWeight:600, fontFamily:f1,
                          background: u.role==="admin"?B.goldLight:u.role==="manager"?B.tealPale:B.warmGray,
                          color: u.role==="admin"?"#96750E":u.role==="manager"?B.teal:B.textMid }}>{u.role}</span>
                        {!u.active && <span style={{ padding:"2px 8px", borderRadius:20, fontSize:11, fontWeight:600, background:B.redPale, color:B.red }}>Inactive</span>}
                        {getUserComplianceBadge(u.id) && (
                          <EmojiIcon
                            emoji={getUserComplianceBadge(u.id)}
                            label={getUserComplianceBadge(u.id) === '🔴' ? 'Has expired compliance records' : 'Has compliance records expiring soon'}
                            style={{ fontSize:14, lineHeight:1 }}
                          />
                        )}
                      </div>
                      <div style={{ fontSize:12, color:B.textLight }}>{u.email}</div>
                    </div>
                  </div>
                  {isMobile && canActOnRow && (
                    <button
                      onClick={() => setTeamRowMenuFor(menuOpen ? null : u.id)}
                      aria-label={`Actions for ${u.name}`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      style={{ flexShrink:0, width:44, height:44, borderRadius:10, border:"1px solid "+B.sand, background:B.white, cursor:"pointer", fontSize:18, color:B.textMid, lineHeight:1 }}>
                      ⋮
                    </button>
                  )}
                </div>
                {canActOnRow && !isMobile && (
                  <div style={{ display:"flex", gap:8, marginTop:10, flexWrap:"wrap" }}>
                    {rowActions.map(a => (
                      <button key={a.key} onClick={a.onClick} style={{ ...btnS, padding:"6px 14px", fontSize:12, ...a.style }}>{a.label}</button>
                    ))}
                  </div>
                )}
                {canActOnRow && isMobile && menuOpen && (
                  <>
                    <div onClick={() => setTeamRowMenuFor(null)} style={{ position:"fixed", inset:0, zIndex:50 }} aria-hidden="true" />
                    <div role="menu" aria-label={`Actions for ${u.name}`} style={{ position:"absolute", top:60, right:8, background:B.white, borderRadius:10, boxShadow:"0 8px 24px rgba(27,42,74,0.15)", border:"1px solid "+B.sand, padding:6, minWidth:160, zIndex:60, display:"flex", flexDirection:"column", gap:2 }}>
                      {rowActions.map(a => (
                        <button key={a.key} role="menuitem"
                          onClick={() => { setTeamRowMenuFor(null); a.onClick(); }}
                          style={{ textAlign:"left", padding:"10px 12px", background:"none", border:"none", cursor:"pointer", fontFamily:f1, fontSize:13, fontWeight:600, borderRadius:6, color:a.style.color || B.textDark }}>
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              );
            })}
          </div>
        }

        {/* Invite Link Generator — admin only */}
        {isAdmin && (
          <div style={{ marginTop:20, paddingTop:18, borderTop:"1px solid "+B.sand }}>
            <div style={{ fontSize:14, fontWeight:700, fontFamily:f1, color:B.navy, marginBottom:4 }}>Invite Link</div>
            <p style={{ fontSize:13, color:B.textLight, margin:"0 0 12px" }}>Generate a link that pre-fills the church code and hub access for new team members.</p>
            {churchHubs.length > 0 && (
              <div style={{ marginBottom:12 }}>
                <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:8 }}>Include hub access</div>
                <div style={{ display:"flex", flexDirection:"column", gap:7 }}>
                  {churchHubs.map(hub => (
                    <label key={hub} style={{ display:"flex", alignItems:"center", gap:10, cursor:"pointer", fontSize:13 }}>
                      <input type="checkbox" checked={inviteHubs.includes(hub)}
                        onChange={e => setInviteHubs(prev => e.target.checked ? [...prev, hub] : prev.filter(h => h !== hub))}
                        style={{ width:15, height:15, accentColor:B.teal }}/>
                      {HUB_LABELS[hub] || hub}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <button onClick={handleCopyInviteLink}
              style={{ ...btnS, padding:"8px 16px", fontSize:13, color:inviteLinkCopied?B.teal:undefined, borderColor:inviteLinkCopied?B.tealPale:undefined }}>
              {inviteLinkCopied ? "Link Copied!" : "Copy Invite Link"}
            </button>
            <div style={{ marginTop:16, paddingTop:16, borderTop:"1px solid "+B.sand }}>
              <div style={{ fontSize:12, color:B.textLight, marginBottom:8 }}>Share this link so anyone outside your org can submit item requests:</div>
              <button onClick={handleCopyRequestLink}
                style={{ ...btnS, padding:"8px 16px", fontSize:13, color:requestLinkCopied?B.teal:undefined, borderColor:requestLinkCopied?B.tealPale:undefined }}>
                {requestLinkCopied ? "Link Copied!" : "📥 Copy Request Form Link"}
              </button>
            </div>
          </div>
        )}
      </div>
      );})()}

      {/* Edit Access Modal */}
      <Modal open={!!editAccessUser} onClose={() => setEditAccessUser(null)} title={`Edit Access — ${editAccessUser?.name}`}>
        {editAccessUser && (
          <div>
            {/* Role */}
            <div style={{ marginBottom:20 }}>
              <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:8 }}>Role</div>
              <div style={{ display:"flex", gap:8 }}>
                {['admin','manager','user'].map(r => (
                  <button key={r} type="button" onClick={() => setEditRole(r)}
                    style={{ padding:"8px 16px", borderRadius:8, border:"1px solid "+(editRole===r?B.teal:B.sand), background:editRole===r?B.tealPale:"transparent", color:editRole===r?B.teal:B.textMid, fontFamily:f1, fontWeight:600, fontSize:13, cursor:"pointer" }}>
                    {r.charAt(0).toUpperCase() + r.slice(1)}
                  </button>
                ))}
              </div>
              {editRole === 'admin' && <p style={{ fontSize:12, color:B.textLight, margin:"8px 0 0" }}>Admins have full access to all settings and church data.</p>}
              {editRole === 'manager' && <p style={{ fontSize:12, color:B.textLight, margin:"8px 0 0" }}>Managers can edit locations/ministries/tags, approve reservations for their assigned ministries, add/edit/retire all items and supplies, create maintenance tickets, manage vendors, run audits, and create bundles.</p>}
            </div>

            {/* Hub Access */}
            {churchHubs.length > 0 && (
              <div style={{ marginBottom:20 }}>
                <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:8 }}>Hub Access</div>
                {editRole === 'admin' ? (
                  <p style={{ fontSize:13, color:B.textLight, margin:0 }}>Admins always have access to all church hubs.</p>
                ) : (
                  <>
                    <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                      {churchHubs.map(hub => (
                        <label key={hub} style={{ display:"flex", alignItems:"center", gap:10, cursor:"pointer", fontSize:14 }}>
                          <input type="checkbox" checked={editHubs.includes(hub)}
                            onChange={e => setEditHubs(prev => e.target.checked ? [...prev, hub] : prev.filter(h => h !== hub))}
                            style={{ width:16, height:16, accentColor:B.teal }}/>
                          {HUB_LABELS[hub] || hub}
                        </label>
                      ))}
                    </div>
                    <p style={{ fontSize:12, color:B.textLight, margin:"8px 0 0" }}>Uncheck hubs to restrict this user's access.</p>
                  </>
                )}
              </div>
            )}

            {/* Managed Ministries — manager role only */}
            {editRole === 'manager' && (settings.ministries || []).length > 0 && (
              <div style={{ marginBottom:20 }}>
                <div style={{ fontSize:12, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:8 }}>Managed Ministries</div>
                <div style={{ display:"flex", flexDirection:"column", gap:8, maxHeight:200, overflowY:"auto" }}>
                  {(settings.ministries || []).map(m => (
                    <label key={m} style={{ display:"flex", alignItems:"center", gap:10, cursor:"pointer", fontSize:14 }}>
                      <input type="checkbox" checked={editMinistries.includes(m)}
                        onChange={e => setEditMinistries(prev => e.target.checked ? [...prev, m] : prev.filter(x => x !== m))}
                        style={{ width:16, height:16, accentColor:B.teal }}/>
                      {m}
                    </label>
                  ))}
                </div>
                <p style={{ fontSize:12, color:B.textLight, margin:"8px 0 0" }}>This manager can manage items and approve reservations in these ministries.</p>
              </div>
            )}

            <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:8 }}>
              <button onClick={() => setEditAccessUser(null)} style={{ ...btnS, padding:"8px 20px" }}>Cancel</button>
              <button onClick={handleSaveAccess} disabled={savingAccess} style={{ ...btnP, padding:"8px 20px", opacity:savingAccess?0.6:1 }}>
                {savingAccess ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Owner Report Panel — suggestions + error log */}
      {isOwner && (
        <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginTop:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
          {/* Tab bar */}
          <div style={{ display:"flex", gap:8, marginBottom:18 }}>
            {[['suggestions','Suggestions'],['churches','Churches'],['suppressions','Email'],['banner','Banner']].map(([key, label]) => (
              <button key={key} onClick={() => setOwnerTab(key)}
                style={{ padding:"6px 18px", borderRadius:20, border:"1px solid "+(ownerTab===key?B.teal:B.sand), background:ownerTab===key?B.tealPale:B.white, color:ownerTab===key?B.teal:B.textMid, fontFamily:f1, fontWeight:600, fontSize:13, cursor:"pointer" }}>
                {label}
              </button>
            ))}
          </div>

          {/* Suggestions tab */}
          {ownerTab === 'suggestions' && (
            <>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:14 }}>
                <h3 style={{ margin:0, fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Suggestions Report</h3>
                <button onClick={handleLoadSuggestions} disabled={loadingSuggestions} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>
                  {loadingSuggestions ? "Loading…" : allSuggestions ? "Refresh" : "Load"}
                </button>
              </div>
              {allSuggestions && (
                <>
                  <div style={{ display:"flex", gap:8, marginBottom:14, flexWrap:"wrap" }}>
                    {["All","Feature Request","Bug Report","Other"].map(cat => {
                      const count = cat === "All" ? allSuggestions.length : allSuggestions.filter(s => s.category === cat).length;
                      return (
                        <button key={cat} onClick={() => setSuggestionFilter(cat)}
                          style={{ padding:"5px 14px", fontSize:12, fontFamily:f1, fontWeight:600, borderRadius:20, border:"1px solid "+(suggestionFilter===cat?B.teal:B.sand), background:suggestionFilter===cat?B.tealPale:B.white, color:suggestionFilter===cat?B.teal:B.textMid, cursor:"pointer" }}>
                          {cat} ({count})
                        </button>
                      );
                    })}
                  </div>
                  {(() => {
                    const filtered = suggestionFilter === "All" ? allSuggestions : allSuggestions.filter(s => s.category === suggestionFilter);
                    if (filtered.length === 0) return <p style={{ color:B.textLight, fontSize:14 }}>No suggestions in this category.</p>;
                    return (
                      <div style={{ display:"flex", flexDirection:"column", gap:8, maxHeight:480, overflowY:"auto" }}>
                        {filtered.map(s => (
                          <div key={s.id} style={{ padding:"12px 14px", borderRadius:10, background:B.warmGray }}>
                            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6, flexWrap:"wrap", gap:6 }}>
                              <span style={{ padding:"2px 10px", borderRadius:20, fontSize:11, fontWeight:600, fontFamily:f1,
                                background: s.category==="Bug Report"?B.redPale:s.category==="Feature Request"?B.tealPale:B.goldLight,
                                color: s.category==="Bug Report"?B.red:s.category==="Feature Request"?B.teal:"#96750E" }}>
                                {s.category}
                              </span>
                              <span style={{ fontSize:11, color:B.textLight }}>{s.churchName} · {s.submittedByName} · {s.submittedAt?.split("T")[0]}</span>
                            </div>
                            <p style={{ margin:0, fontSize:14, color:B.textDark, fontFamily:f2 }}>{s.text}</p>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </>
              )}
              {!allSuggestions && <p style={{ color:B.textLight, fontSize:13, margin:0 }}>Click "Load" to see all submitted feedback.</p>}
            </>
          )}

          {/* Churches tab */}
          {ownerTab === 'churches' && (
            <>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:14 }}>
                <div>
                  <h3 style={{ margin:"0 0 2px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Registered Churches</h3>
                  {allChurches && <p style={{ margin:0, fontSize:12, color:B.textLight }}>{allChurches.length} total</p>}
                </div>
                <button onClick={handleLoadChurches} disabled={loadingChurches} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>
                  {loadingChurches ? "Loading…" : allChurches ? "Refresh" : "Load"}
                </button>
              </div>
              {allChurches && (
                allChurches.length === 0
                  ? <p style={{ color:B.textLight, fontSize:14 }}>No churches registered yet.</p>
                  : <div style={{ display:"flex", flexDirection:"column", gap:8, maxHeight:480, overflowY:"auto" }}>
                      {allChurches.map(c => {
                        const date = c.createdAt?.toDate?.()?.toISOString?.()?.split('T')[0] || c.createdAt?.split?.('T')[0] || '—';
                        return (
                          <div key={c.id} style={{ padding:"12px 14px", borderRadius:10, background:B.warmGray, display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
                            <div>
                              <div style={{ fontWeight:600, fontSize:14, color:B.navy, fontFamily:f1 }}>{c.churchName || '—'}</div>
                              <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>Code: <span style={{ fontFamily:"monospace" }}>{c.churchCode || '—'}</span></div>
                            </div>
                            <div style={{ display:"flex", gap:16, alignItems:"center", flexShrink:0 }}>
                              <span style={{ fontSize:12, color:B.textMid }}><strong>{c.itemCount ?? '—'}</strong> items</span>
                              <span style={{ fontSize:12, color:B.textMid }}><strong>{c.userCount ?? '—'}</strong> users</span>
                              <span style={{ fontSize:12, color:B.textLight }}>{date}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
              )}
              {!allChurches && <p style={{ color:B.textLight, fontSize:13, margin:0 }}>Click "Load" to see all registered churches.</p>}
            </>
          )}

          {/* Email suppressions tab (audit L9) */}
          {ownerTab === 'suppressions' && (
            <>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6 }}>
                <h3 style={{ margin:0, fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Email Suppressions</h3>
                <button onClick={handleLoadSuppressions} disabled={loadingSuppressions} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>
                  {loadingSuppressions ? "Loading…" : suppressions ? "Refresh" : "Load"}
                </button>
              </div>
              <p style={{ margin:"0 0 14px", fontSize:12, color:B.textLight }}>
                Addresses our email provider flagged (bounce, spam report, unsubscribe). Suppressed addresses are skipped by all outbound email. Re-subscribe only with the recipient's consent.
              </p>
              {suppressions && (
                suppressions.length === 0
                  ? <p style={{ color:B.textLight, fontSize:14 }}>No suppressed addresses.</p>
                  : <div style={{ display:"flex", flexDirection:"column", gap:8, maxHeight:480, overflowY:"auto" }}>
                      {suppressions.map(s => {
                        const active = s.active !== false;
                        return (
                          <div key={s.id} style={{ padding:"12px 14px", borderRadius:10, background:B.warmGray, display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
                            <div>
                              <div style={{ fontWeight:600, fontSize:14, color:B.navy, fontFamily:f1 }}>{s.email || s.id}</div>
                              <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>
                                {s.lastEvent || 'suppressed'}{s.lastReason ? ' · ' + s.lastReason : ''}{typeof s.eventCount === 'number' ? ' · ' + s.eventCount + '×' : ''}
                              </div>
                            </div>
                            <div style={{ display:"flex", gap:10, alignItems:"center", flexShrink:0 }}>
                              <span style={{ fontSize:11, fontWeight:700, fontFamily:f1, padding:"2px 10px", borderRadius:20,
                                background: active ? B.redPale : B.tealPale, color: active ? B.red : B.teal }}>
                                {active ? 'Suppressed' : 'Active'}
                              </span>
                              <button onClick={() => handleToggleSuppression(s.id, !active)} disabled={togglingSuppressionId === s.id}
                                style={{ ...btnS, padding:"5px 12px", fontSize:12, opacity: togglingSuppressionId === s.id ? 0.6 : 1 }}>
                                {togglingSuppressionId === s.id ? '…' : active ? 'Re-subscribe' : 'Re-suppress'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
              )}
              {!suppressions && <p style={{ color:B.textLight, fontSize:13, margin:0 }}>Click "Load" to see suppressed email addresses.</p>}
            </>
          )}

          {/* App-wide banner tab */}
          {ownerTab === 'banner' && (
            <>
              <h3 style={{ margin:"0 0 6px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>App-Wide Banner</h3>
              <p style={{ margin:"0 0 16px", fontSize:13, color:B.textLight, lineHeight:1.6 }}>
                Shows a banner to <strong>every signed-in user across all churches</strong>. Use the maintenance type during an update window ("we're updating, back soon") — it can't be dismissed. Use the announcement type for general notices — users can dismiss it, and posting a new message re-shows it.
              </p>

              <label style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16, cursor:"pointer" }}>
                <input type="checkbox" checked={bannerActive} onChange={e=>setBannerActive(e.target.checked)} style={{ width:18, height:18, accentColor:B.teal, cursor:"pointer" }} />
                <span style={{ fontSize:14, fontWeight:600, fontFamily:f1, color:B.navy }}>Banner active (visible to everyone)</span>
              </label>

              <div style={{ display:"flex", gap:10, marginBottom:16, flexWrap:"wrap" }}>
                {[['info','📣 Announcement'],['maintenance','🛠️ Maintenance']].map(([val,label]) => (
                  <button key={val} onClick={()=>setBannerType(val)}
                    style={{ padding:"7px 16px", borderRadius:20, border:"1px solid "+(bannerType===val?B.teal:B.sand), background:bannerType===val?B.tealPale:B.white, color:bannerType===val?B.teal:B.textMid, fontFamily:f1, fontWeight:600, fontSize:13, cursor:"pointer" }}>
                    {label}
                  </button>
                ))}
              </div>

              <FF label="Message">
                <textarea value={bannerMessage} onChange={e=>setBannerMessage(e.target.value)} rows={2} maxLength={300}
                  placeholder="e.g. ChurchOpsHub is updating — back in ~20 minutes. Finish your current edit and we'll be right back."
                  style={{ ...inp, resize:"vertical", fontFamily:f2 }} />
              </FF>

              {bannerMessage.trim() && (
                <div style={{ marginTop:6, marginBottom:16 }}>
                  <div style={{ fontSize:11, color:B.textLight, fontFamily:f1, marginBottom:6 }}>Preview</div>
                  <div style={{ background: bannerType==='maintenance' ? '#FFF1F2' : B.tealPale, border:`1px solid ${bannerType==='maintenance' ? '#FECACA' : B.teal}`, borderRadius:8, padding:'10px 14px', fontSize:13, fontWeight:600, fontFamily:f1, color: bannerType==='maintenance' ? '#B91C1C' : B.teal }}>
                    {bannerType==='maintenance' ? '🛠️ ' : '📣 '}{bannerMessage.trim()}
                  </div>
                </div>
              )}

              <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                <button onClick={handleSaveBanner} disabled={bannerSaving || (bannerActive && !bannerMessage.trim())}
                  style={{ ...btnP, opacity:(bannerSaving || (bannerActive && !bannerMessage.trim()))?0.6:1 }}>
                  {bannerSaving ? "Saving…" : "Save banner"}
                </button>
                {bannerSaved && <span style={{ fontSize:13, color:B.teal, fontWeight:600, fontFamily:f1 }}>Saved ✓</span>}
              </div>
            </>
          )}
        </div>
      )}

      {/* Notifications */}
      <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginTop:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <h3 style={{ margin:"0 0 6px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Notifications</h3>
        <p style={{ margin:"0 0 16px", fontSize:13, color:B.textLight }}>Choose how you're notified. In-app shows in the 🔔 bell; push reaches your device even when the app is closed.</p>
        <div style={{ marginBottom:16 }}>
          <button onClick={handleEnablePush} disabled={pushBusy || !pushSupp} style={{ ...btnS, opacity:(pushBusy||!pushSupp)?0.6:1 }}>
            {pushBusy ? 'Enabling…' : 'Enable push on this device'}
          </button>
          {!pushSupp && <span style={{ marginLeft:10, fontSize:12, color:B.textLight }}>Web push isn't supported in this browser.</span>}
          {pushMsg && <div style={{ marginTop:8, fontSize:13, color:B.teal, fontFamily:f1 }}>{pushMsg}</div>}
        </div>
        <div style={{ display:"flex", flexDirection:"column" }}>
          <div style={{ display:"flex", alignItems:"center", padding:"6px 0", borderBottom:"1px solid "+B.cream }}>
            <span style={{ flex:1 }} />
            <span style={{ width:64, textAlign:"center", fontSize:11, color:B.textLight, fontFamily:f1, fontWeight:600 }}>In-app</span>
            <span style={{ width:64, textAlign:"center", fontSize:11, color:B.textLight, fontFamily:f1, fontWeight:600 }}>Push</span>
          </div>
          {NOTIF_EVENTS.map(([type, label]) => (
            <div key={type} style={{ display:"flex", alignItems:"center", padding:"8px 0", borderBottom:"1px solid "+B.cream }}>
              <span style={{ flex:1, fontSize:14, color:B.textDark }}>{label}</span>
              <span style={{ width:64, textAlign:"center" }}>
                <input type="checkbox" checked={prefOn(type,'inApp')} onChange={()=>toggleNotifPref(type,'inApp')} aria-label={`${label} — in-app`} style={{ width:16, height:16, accentColor:B.teal, cursor:"pointer" }} />
              </span>
              <span style={{ width:64, textAlign:"center" }}>
                <input type="checkbox" checked={prefOn(type,'push')} onChange={()=>toggleNotifPref(type,'push')} aria-label={`${label} — push`} style={{ width:16, height:16, accentColor:B.teal, cursor:"pointer" }} />
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Suggestions */}
      <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid "+B.sand, marginTop:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <h3 style={{ margin:"0 0 6px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Submit a Suggestion</h3>
        <p style={{ margin:"0 0 14px", fontSize:13, color:B.textLight }}>Have an idea or found a bug? We'd love to hear from you.</p>
        {suggestionSent ? (
          <div style={{ background:B.tealPale, border:"1px solid "+B.teal, borderRadius:10, padding:"14px 18px", color:B.teal, fontWeight:600, fontFamily:f1, fontSize:14 }}>
            Thanks for your feedback! We read every suggestion.
          </div>
        ) : (
          <>
            <div style={{ display:"flex", gap:8, marginBottom:10 }}>
              {["Feature Request","Bug Report","Other"].map(cat => (
                <button key={cat} onClick={() => setSuggestionCategory(cat)}
                  style={{ padding:"5px 14px", fontSize:12, fontFamily:f1, fontWeight:600, borderRadius:20, border:"1px solid "+(suggestionCategory===cat?B.teal:B.sand), background:suggestionCategory===cat?B.tealPale:B.white, color:suggestionCategory===cat?B.teal:B.textMid, cursor:"pointer" }}>
                  {cat}
                </button>
              ))}
            </div>
            <textarea
              value={suggestionText}
              onChange={e => setSuggestionText(e.target.value)}
              placeholder="Describe your idea or issue..."
              rows={4}
              style={{ ...inp, width:"100%", resize:"vertical", fontFamily:f2, fontSize:14, boxSizing:"border-box" }}
            />
            <div style={{ marginTop:10, display:"flex", justifyContent:"flex-end" }}>
              <button onClick={handleSubmitSuggestion} disabled={!suggestionText.trim() || suggestionLoading}
                style={{ ...btnP, opacity:(!suggestionText.trim()||suggestionLoading)?0.5:1 }}>
                {suggestionLoading ? "Sending…" : "Send Suggestion"}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Help Center */}
      <div style={{ background:B.white, borderRadius:14, padding:"18px 24px", border:"1px solid "+B.sand, marginTop:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)", display:"flex", alignItems:"center", justifyContent:"space-between", gap:16, flexWrap:"wrap" }}>
        <div>
          <h3 style={{ margin:"0 0 2px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.navy }}>Help Center</h3>
          <p style={{ margin:0, fontSize:13, color:B.textLight }}>Guides for every feature, hub docs, and FAQ.</p>
        </div>
        <a href="?help" style={{ display:"inline-block", padding:"8px 18px", borderRadius:10, border:"1px solid "+B.sand, background:B.white, color:B.teal, fontSize:13, fontWeight:600, fontFamily:f1, textDecoration:"none", flexShrink:0 }}>
          Open Help Center →
        </a>
      </div>

      {/* Danger Zone */}
      <div style={{ background:B.white, borderRadius:14, padding:"22px 24px", border:"1px solid #FECDCA", marginTop:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <h3 style={{ margin:"0 0 4px", fontFamily:f1, fontSize:16, fontWeight:700, color:B.red }}>Danger Zone</h3>
        <p style={{ margin:"0 0 16px", fontSize:13, color:B.textLight }}>Permanent actions that cannot be undone.</p>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:16, flexWrap:"wrap" }}>
          <div>
            <p style={{ margin:"0 0 2px", fontWeight:600, fontFamily:f1, fontSize:14, color:B.textDark }}>Delete My Account</p>
            <p style={{ margin:0, fontSize:13, color:B.textLight }}>
              {isAdmin
                ? "Removes your account and profile. Your church's inventory data will remain but become unmanaged. Contact us to arrange a full data deletion."
                : "Permanently removes your account and profile from ChurchOpsHub."}
            </p>
          </div>
          <button onClick={() => { setShowDeleteModal(true); setDeleteError(""); setDeletePassword(""); setDeleteConfirmText(""); }}
            style={{ ...btnS, borderColor:B.red, color:B.red, flexShrink:0, whiteSpace:"nowrap" }}>
            Delete Account
          </button>
        </div>
      </div>

      {/* Upgrade Modal */}
      <Modal open={showUpgradeModal} onClose={() => { setShowUpgradeModal(false); setBillingError(""); }} title="Subscribe to ChurchOpsHub">
        {billingLoading ? (
          <div style={{ textAlign:"center", padding:"32px 0" }}><Spinner /></div>
        ) : (
          <>
            {billingError && <p style={{ color:B.red, fontSize:13, marginBottom:12 }}>{billingError}</p>}

            {/* The single ChurchOpsHub plan */}
            <div style={{ background:B.navy, borderRadius:14, padding:"22px 22px 24px", marginBottom:8 }}>
              <div style={{ fontFamily:f1, fontWeight:700, fontSize:16, color:"#fff", marginBottom:6 }}>ChurchOpsHub</div>
              <p style={{ color:"rgba(255,255,255,0.65)", fontSize:13, margin:"0 0 16px", lineHeight:1.5 }}>
                Every hub — inventory &amp; supplies, reservations, tasks &amp; maintenance, contractor hours, job &amp; volunteer shifts, people access &amp; compliance, insights, and accountability. <strong style={{ color:"#fff" }}>Unlimited team members.</strong>
              </p>
              <div style={{ display:"flex", gap:12, flexWrap:"wrap" }}>
                {/* Monthly */}
                <div style={{ flex:"1 1 180px", background:"rgba(255,255,255,0.06)", borderRadius:12, padding:"16px 18px", border:"1px solid rgba(255,255,255,0.12)" }}>
                  <div style={{ display:"flex", alignItems:"baseline", gap:4, marginBottom:12 }}>
                    <span style={{ fontFamily:f1, fontWeight:800, fontSize:26, color:"#fff" }}>${entitlement.PRICE.monthly}</span>
                    <span style={{ fontSize:13, color:"rgba(255,255,255,0.55)" }}>/mo</span>
                  </div>
                  <button onClick={() => handleCheckout('flat_monthly')} style={{ ...btnP, width:"100%", background:B.teal, fontSize:13 }}>
                    Subscribe monthly
                  </button>
                </div>
                {/* Annual */}
                <div style={{ flex:"1 1 180px", background:"rgba(255,255,255,0.06)", borderRadius:12, padding:"16px 18px", border:`1px solid ${B.gold}`, position:"relative" }}>
                  <span style={{ position:"absolute", top:-9, right:14, background:B.gold, color:B.navy, fontFamily:f1, fontWeight:800, fontSize:10, padding:"3px 10px", borderRadius:100, letterSpacing:1 }}>2 MONTHS FREE</span>
                  <div style={{ display:"flex", alignItems:"baseline", gap:4, marginBottom:12 }}>
                    <span style={{ fontFamily:f1, fontWeight:800, fontSize:26, color:"#fff" }}>${entitlement.PRICE.annual}</span>
                    <span style={{ fontSize:13, color:"rgba(255,255,255,0.55)" }}>/yr</span>
                  </div>
                  <button onClick={() => handleCheckout('flat_annual')} style={{ ...btnP, width:"100%", background:B.gold, color:B.navy, fontSize:13 }}>
                    Subscribe yearly
                  </button>
                </div>
              </div>
            </div>
            <p style={{ color:B.textLight, fontSize:12, textAlign:"center", margin:"0" }}>
              One plan, everything included. Cancel anytime.
            </p>
          </>
        )}
      </Modal>

      {/* Delete Account Modal */}
      <Modal open={showDeleteModal} onClose={() => setShowDeleteModal(false)} title="Delete Your Account">
        {isAdmin && (
          <div style={{ background:B.redPale, border:"1px solid #FECDCA", borderRadius:10, padding:"12px 16px", marginBottom:16 }}>
            <p style={{ margin:"0 0 6px", fontWeight:700, fontFamily:f1, fontSize:13, color:B.red }}>Admin Account Warning</p>
            <p style={{ margin:0, fontSize:13, color:B.red, lineHeight:1.5 }}>
              You are the admin for this church. Deleting your account will remove your profile and login access, but your church's inventory, team members, and data will remain in the system unmanaged. If you want all church data permanently deleted, email us at <a href="mailto:churchopshub@gmail.com" style={{ color:B.red }}>churchopshub@gmail.com</a> after deleting your account.
            </p>
          </div>
        )}
        <p style={{ margin:"0 0 16px", fontSize:14, color:B.textDark, lineHeight:1.5 }}>
          This will permanently delete your account and remove your profile. This action <strong>cannot be undone</strong>.
        </p>
        {!isGoogle && (
          <FF label="Confirm your password">
            <input type="password" style={inp} value={deletePassword} onChange={e => setDeletePassword(e.target.value)} placeholder="Enter your password" />
          </FF>
        )}
        <FF label={`Type DELETE to confirm`}>
          <input style={inp} value={deleteConfirmText} onChange={e => setDeleteConfirmText(e.target.value)} placeholder="DELETE" />
        </FF>
        {deleteError && <p style={{ color:B.red, fontSize:13, fontWeight:600, margin:"0 0 12px" }}>{deleteError}</p>}
        <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
          <button onClick={() => setShowDeleteModal(false)} style={btnS}>Cancel</button>
          <button
            onClick={handleDeleteAccount}
            disabled={deleting || deleteConfirmText !== "DELETE" || (!isGoogle && !deletePassword)}
            style={{ ...btnS, borderColor:B.red, color:B.red, opacity:(deleting || deleteConfirmText !== "DELETE" || (!isGoogle && !deletePassword)) ? 0.5 : 1 }}>
            {deleting ? "Deleting…" : "Delete My Account"}
          </button>
        </div>
      </Modal>

      {/* ═══ SPACES MODAL ═══ */}
      <Modal open={showSpacesModal} onClose={() => { setShowSpacesModal(false); setEditRoomId(null); setRoomForm(EMPTY_ROOM_FORM); setRoomPhotoFile(null); }} title="Manage Spaces" wide>
        {/* Add / Edit form */}
        <div style={{ background:B.warmGray, borderRadius:12, padding:"16px 18px", marginBottom:20 }}>
          <div style={{ fontFamily:f1, fontWeight:700, fontSize:14, color:B.navy, marginBottom:12 }}>{editRoomId ? 'Edit Space' : 'Add New Space'}</div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
            <FF label="Name" required>
              <input style={inp} value={roomForm.name} onChange={e => setRoomForm(f => ({ ...f, name:e.target.value }))} placeholder="e.g. Sanctuary"/>
            </FF>
            <FF label="Capacity">
              <input style={inp} type="number" min="0" value={roomForm.capacity} onChange={e => setRoomForm(f => ({ ...f, capacity:e.target.value }))} placeholder="Max occupancy"/>
            </FF>
          </div>
          <FF label="Location">
            <input style={inp} value={roomForm.location} onChange={e => setRoomForm(f => ({ ...f, location:e.target.value }))} placeholder="e.g. Main Building, Annex"/>
          </FF>
          <FF label="Description">
            <input style={inp} value={roomForm.description} onChange={e => setRoomForm(f => ({ ...f, description:e.target.value }))} placeholder="Brief description of the space"/>
          </FF>
          <FF label="Amenities (comma-separated)">
            <input style={inp} value={roomForm.amenities} onChange={e => setRoomForm(f => ({ ...f, amenities:e.target.value }))} placeholder="e.g. Projector, Sound System, Whiteboard"/>
          </FF>

          {/* Photo */}
          <FF label="Photo (optional)">
            <div style={{ display:'flex', alignItems:'center', gap:12 }}>
              {(roomPhotoFile || roomForm.photoUrl) && (
                <img src={roomPhotoFile ? URL.createObjectURL(roomPhotoFile) : roomForm.photoUrl} alt="" style={{ width:64, height:64, objectFit:'cover', borderRadius:8, border:'1px solid '+B.sand }}/>
              )}
              <label style={{ ...btnS, cursor:'pointer', fontSize:13, padding:'8px 14px' }}>
                {(roomForm.photoUrl || roomPhotoFile) ? 'Change photo' : 'Upload photo'}
                <input type="file" accept="image/*" style={{ display:'none' }} onChange={e => setRoomPhotoFile(e.target.files?.[0] || null)}/>
              </label>
              {(roomPhotoFile || roomForm.photoUrl) && <button type="button" onClick={()=>{ setRoomPhotoFile(null); setRoomForm(f=>({ ...f, photoUrl:'' })); }} style={{ background:'none', border:'none', color:B.red, cursor:'pointer', fontSize:13, fontWeight:600 }}>Remove</button>}
            </div>
          </FF>

          {/* Calendar color */}
          <FF label="Calendar color (optional)">
            <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
              {ROOM_COLOR_SWATCHES.map(c => {
                const on = roomForm.color === c;
                return <button key={c} type="button" aria-label={`Color ${c}`} onClick={()=>setRoomForm(f=>({ ...f, color: on ? '' : c }))}
                  style={{ width:26, height:26, borderRadius:7, background:c, border:on?'3px solid '+B.navy:'2px solid '+B.white, boxShadow:'0 0 0 1px '+B.sand, cursor:'pointer' }}/>;
              })}
              {roomForm.color && <button type="button" onClick={()=>setRoomForm(f=>({ ...f, color:'' }))} style={{ background:'none', border:'none', color:B.textLight, cursor:'pointer', fontSize:12, fontWeight:600 }}>Auto</button>}
            </div>
            <div style={{ fontSize:12, color:B.textLight, marginTop:6 }}>How this space appears on the reservations calendar. Leave on Auto to assign one for you.</div>
          </FF>

          {/* Default setup / teardown buffers */}
          <div style={{ display:'flex', gap:12 }}>
            <div style={{ flex:1 }}><FF label="Default setup (min)"><input style={inp} type="number" min="0" value={roomForm.defaultSetupMinutes} onChange={e => setRoomForm(f => ({ ...f, defaultSetupMinutes:e.target.value }))} placeholder="0"/></FF></div>
            <div style={{ flex:1 }}><FF label="Default teardown (min)"><input style={inp} type="number" min="0" value={roomForm.defaultTeardownMinutes} onChange={e => setRoomForm(f => ({ ...f, defaultTeardownMinutes:e.target.value }))} placeholder="0"/></FF></div>
          </div>
          <div style={{ fontSize:12, color:B.textLight, marginTop:-8, marginBottom:8 }}>Time held before/after each booking of this space so back-to-back events don't collide. Optional — leave at 0 for none; pre-fills new bookings (still editable per booking).</div>

          {/* Booking policy */}
          <FF label="Booking policy">
            <select style={{ ...inp, cursor:'pointer' }} value={roomForm.bookingPolicy || 'request'} onChange={e => setRoomForm(f => ({ ...f, bookingPolicy:e.target.value }))}>
              <option value="request">Requires approval (default)</option>
              <option value="open">Open — anyone can book without approval</option>
            </select>
            <div style={{ fontSize:12, color:B.textLight, marginTop:6 }}>"Open" books this space instantly for any member (conflicts + availability are still checked). Use for low-stakes spaces like a prayer room.</div>
          </FF>

          {/* Approvers */}
          <FF label="Who can approve bookings for this space (optional)">
            <div style={{ display:'flex', flexWrap:'wrap', gap:8 }}>
              {(users||[]).filter(u => u.active !== false && (u.role==='admin' || u.role==='manager')).map(u => {
                const on = (roomForm.approverUids||[]).includes(u.id);
                return (
                  <button key={u.id} type="button"
                    onClick={()=>setRoomForm(f=>({ ...f, approverUids: on ? (f.approverUids||[]).filter(x=>x!==u.id) : [...(f.approverUids||[]), u.id] }))}
                    style={{ padding:'6px 12px', borderRadius:20, border:'1px solid '+(on?B.teal:B.sand), background:on?B.tealPale:B.white, color:on?B.teal:B.textMid, fontSize:13, fontWeight:600, cursor:'pointer', fontFamily:f1 }}>
                    {on ? '✓ ' : ''}{u.name}
                  </button>
                );
              })}
            </div>
            <div style={{ fontSize:12, color:B.textLight, marginTop:6 }}>Admins can always approve. Add people here to let them approve bookings for this space too.</div>
          </FF>

          {/* Blackout dates */}
          <FF label="Blackout dates — space unavailable on these days (optional)">
            <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
              <input type="date" style={{ ...inp, width:'auto' }} value={blackoutDraft} onChange={e=>setBlackoutDraft(e.target.value)}/>
              <button type="button" disabled={!blackoutDraft} onClick={()=>{ if(!blackoutDraft) return; setRoomForm(f=>({ ...f, blackoutDates:[...new Set([...(f.blackoutDates||[]), blackoutDraft])].sort() })); setBlackoutDraft(''); }} style={{ ...btnS, fontSize:13, opacity:blackoutDraft?1:.5 }}>Add</button>
            </div>
            {(roomForm.blackoutDates||[]).length>0 && <div style={{ display:'flex', flexWrap:'wrap', gap:6, marginTop:8 }}>
              {roomForm.blackoutDates.map(d => <span key={d} style={{ display:'inline-flex', alignItems:'center', gap:6, background:B.warmGray, borderRadius:16, padding:'4px 10px', fontSize:12, fontFamily:f1 }}>{d}<button type="button" onClick={()=>setRoomForm(f=>({ ...f, blackoutDates:(f.blackoutDates||[]).filter(x=>x!==d) }))} style={{ border:'none', background:'none', cursor:'pointer', color:B.red, fontWeight:700, lineHeight:1 }}>×</button></span>)}
            </div>}
          </FF>

          {/* Weekly blocked windows */}
          <FF label="Weekly blocked hours — e.g. Sunday service (optional)">
            <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
              <select style={{ ...inp, width:'auto', cursor:'pointer' }} value={windowDraft.day} onChange={e=>setWindowDraft(d=>({ ...d, day:e.target.value }))}>
                {DAY_LABELS.map((lbl,i)=><option key={i} value={i}>{lbl}</option>)}
              </select>
              <input type="time" style={{ ...inp, width:'auto' }} value={windowDraft.start} onChange={e=>setWindowDraft(d=>({ ...d, start:e.target.value }))}/>
              <span style={{ color:B.textLight }}>to</span>
              <input type="time" style={{ ...inp, width:'auto' }} value={windowDraft.end} onChange={e=>setWindowDraft(d=>({ ...d, end:e.target.value }))}/>
              <input style={{ ...inp, width:130 }} placeholder="Label (optional)" value={windowDraft.label} onChange={e=>setWindowDraft(d=>({ ...d, label:e.target.value }))}/>
              <button type="button" disabled={!windowDraft.start || !windowDraft.end || windowDraft.end<=windowDraft.start}
                onClick={()=>{ setRoomForm(f=>({ ...f, blockedWindows:[...(f.blockedWindows||[]), { day:Number(windowDraft.day), start:windowDraft.start, end:windowDraft.end, label:windowDraft.label.trim() }] })); setWindowDraft(d=>({ ...d, start:'', end:'', label:'' })); }}
                style={{ ...btnS, fontSize:13, opacity:(!windowDraft.start || !windowDraft.end || windowDraft.end<=windowDraft.start)?.5:1 }}>Add</button>
            </div>
            {(roomForm.blockedWindows||[]).length>0 && <div style={{ display:'flex', flexDirection:'column', gap:4, marginTop:8 }}>
              {roomForm.blockedWindows.map((w,i) => <div key={i} style={{ display:'flex', alignItems:'center', gap:8, fontSize:13 }}><span>{DAY_LABELS[w.day]} {w.start}–{w.end}{w.label?` · ${w.label}`:''}</span><button type="button" onClick={()=>setRoomForm(f=>({ ...f, blockedWindows:(f.blockedWindows||[]).filter((_,j)=>j!==i) }))} style={{ border:'none', background:'none', cursor:'pointer', color:B.red, fontWeight:700, lineHeight:1 }}>×</button></div>)}
            </div>}
          </FF>

          {/* Per-space calendar feed — subscribe to just this room's bookings. */}
          {editRoomId && settings?.feedToken && userProfile?.churchId && (() => {
            const roomFeed = `https://us-central1-church-inventory-9615c.cloudfunctions.net/icsCalendarFeed?churchId=${encodeURIComponent(userProfile.churchId)}&token=${encodeURIComponent(settings.feedToken)}&room=${encodeURIComponent(editRoomId)}`;
            const roomGcal = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(roomFeed.replace(/^https?:\/\//, 'webcal://'))}`;
            return (
              <div style={{ background:B.white, border:"1px solid "+B.sand, borderRadius:10, padding:"12px 14px", marginBottom:14 }}>
                <div style={{ fontFamily:f1, fontWeight:700, fontSize:13, color:B.navy, marginBottom:4 }}>Calendar feed for this space</div>
                <div style={{ fontSize:12, color:B.textMid, fontFamily:f2, marginBottom:10 }}>A ministry can subscribe to just this room's bookings in Google or Apple Calendar.</div>
                <div style={{ display:"flex", gap:10, flexWrap:"wrap", alignItems:"center" }}>
                  <a href={roomGcal} target="_blank" rel="noopener noreferrer" style={{ ...btnS, fontSize:12, padding:"7px 14px", textDecoration:"none", display:"inline-flex", alignItems:"center", gap:6 }}>
                    <EmojiIcon emoji="📅" decorative /> Add to Google Calendar
                  </a>
                  <button type="button" onClick={()=>{ navigator.clipboard.writeText(roomFeed).catch(()=>{}); setRoomFeedCopied(true); setTimeout(()=>setRoomFeedCopied(false), 2000); }} style={{ background:"none", border:"none", color:roomFeedCopied?B.teal:B.textMid, cursor:"pointer", fontSize:12, fontFamily:f1, fontWeight:600, padding:0 }}>
                    {roomFeedCopied ? "Copied!" : "Copy feed link"}
                  </button>
                </div>
              </div>
            );
          })()}

          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:4 }}>
            {editRoomId && <button onClick={() => { setEditRoomId(null); setRoomForm(EMPTY_ROOM_FORM); setRoomPhotoFile(null); }} style={btnS}>Cancel Edit</button>}
            <button
              disabled={savingRoom || !roomForm.name.trim()}
              style={{ ...btnP, opacity:(!roomForm.name.trim() || savingRoom) ? .5 : 1 }}
              onClick={async () => {
                if (!roomForm.name.trim()) return;
                setSavingRoom(true);
                try {
                  let photoUrl = roomForm.photoUrl || '';
                  if (roomPhotoFile) {
                    const resized = await resizeImageForUpload(roomPhotoFile);
                    const sRef = storageRef(storage, `churches/${userProfile.churchId}/rooms/${Date.now()}`);
                    await uploadBytes(sRef, resized, { contentType: 'image/jpeg' });
                    photoUrl = await getDownloadURL(sRef);
                  }
                  const payload = {
                    name: roomForm.name.trim(),
                    capacity: roomForm.capacity ? parseInt(roomForm.capacity, 10) : null,
                    location: roomForm.location.trim() || null,
                    description: roomForm.description.trim() || null,
                    amenities: roomForm.amenities ? roomForm.amenities.split(',').map(a => a.trim()).filter(Boolean) : [],
                    photoUrl: photoUrl || null,
                    approverUids: roomForm.approverUids || [],
                    blackoutDates: roomForm.blackoutDates || [],
                    blockedWindows: roomForm.blockedWindows || [],
                    color: roomForm.color || null,
                    defaultSetupMinutes: roomForm.defaultSetupMinutes ? parseInt(roomForm.defaultSetupMinutes, 10) : 0,
                    defaultTeardownMinutes: roomForm.defaultTeardownMinutes ? parseInt(roomForm.defaultTeardownMinutes, 10) : 0,
                    bookingPolicy: roomForm.bookingPolicy === 'open' ? 'open' : 'request',
                  };
                  const saved = editRoomId ? await updateRoom(editRoomId, payload) : await addRoom(payload);
                  if (!saved) return; // the store already said why; keep the form
                  setEditRoomId(null);
                  setRoomForm(EMPTY_ROOM_FORM);
                  setRoomPhotoFile(null);
                } finally {
                  setSavingRoom(false);
                }
              }}>
              {savingRoom ? 'Saving...' : editRoomId ? 'Save Changes' : 'Add Space'}
            </button>
          </div>
        </div>
        {/* Existing rooms list */}
        <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
          {(rooms || []).length === 0 && <p style={{ color:B.textLight, fontSize:14, textAlign:"center", padding:16 }}>No spaces yet. Add one above.</p>}
          {(rooms || []).map(r => (
            <div key={r._docId} style={{ display:"flex", alignItems:"center", gap:10, padding:"12px 14px", borderRadius:10, background:r.active === false ? B.warmGray : B.white, border:"1px solid "+B.sand, opacity:r.active === false ? .6 : 1 }}>
              {r.photoUrl && <img src={r.photoUrl} alt="" style={{ width:44, height:44, objectFit:'cover', borderRadius:8, border:'1px solid '+B.sand, flexShrink:0 }}/>}
              <div style={{ flex:1 }}>
                <div style={{ fontWeight:700, fontSize:14, color:B.navy, fontFamily:f1, display:'flex', alignItems:'center', gap:7 }}>{r.color && <span style={{ width:10, height:10, borderRadius:3, background:r.color, flexShrink:0 }}/>}{r.name}{r.active === false ? ' (archived)' : ''}</div>
                <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>
                  {(() => {
                    const itemCount = (items || []).filter(i => i.roomDocId === r._docId && i.status !== 'Disposed').length;
                    return [r.capacity ? `Cap. ${r.capacity}` : null, r.location, (r.amenities||[]).join(', '), itemCount > 0 ? `📦 ${itemCount} item${itemCount>1?'s':''}` : null].filter(Boolean).join(' · ') || 'No details';
                  })()}
                </div>
                {((r.blackoutDates||[]).length>0 || (r.blockedWindows||[]).length>0 || (r.approverUids||[]).length>0) && (
                  <div style={{ fontSize:11, color:B.textLight, marginTop:3 }}>
                    {[(r.approverUids||[]).length>0 ? `${r.approverUids.length} approver${r.approverUids.length>1?'s':''}` : null,
                      (r.blockedWindows||[]).length>0 ? `${r.blockedWindows.length} weekly block${r.blockedWindows.length>1?'s':''}` : null,
                      (r.blackoutDates||[]).length>0 ? `${r.blackoutDates.length} blackout date${r.blackoutDates.length>1?'s':''}` : null,
                    ].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
              <button onClick={() => { setEditRoomId(r._docId); setRoomPhotoFile(null); setRoomForm({ name:r.name, capacity:r.capacity ?? '', location:r.location||'', description:r.description||'', amenities:(r.amenities||[]).join(', '), photoUrl:r.photoUrl||'', approverUids:r.approverUids||[], blackoutDates:r.blackoutDates||[], blockedWindows:r.blockedWindows||[], color:r.color||'', defaultSetupMinutes:r.defaultSetupMinutes ?? '', defaultTeardownMinutes:r.defaultTeardownMinutes ?? '', bookingPolicy:r.bookingPolicy || 'request' }); }}
                style={{ background:"none", border:"none", color:B.teal, cursor:"pointer", fontSize:13, fontWeight:600, padding:"4px 8px" }}>Edit</button>
              {r.active === false
                ? <button onClick={() => updateRoom(r._docId, { active:true })} style={{ background:"none", border:"none", color:B.teal, cursor:"pointer", fontSize:13, fontWeight:600, padding:"4px 8px" }}>Restore</button>
                : <button onClick={async () => {
                    const ok = await confirm({
                      title: 'Archive space?',
                      message: <>Archive <strong>{r.name}</strong>. It will no longer appear as a reservable space.</>,
                      confirmLabel: 'Archive',
                      danger: true,
                    });
                    if (!ok) return;
                    if (!await updateRoom(r._docId, { active:false })) return;
                    setUndo({ message: `"${r.name}" archived.`, onUndo: () => updateRoom(r._docId, { active:true }) });
                  }} style={{ background:"none", border:"none", color:B.red, cursor:"pointer", fontSize:13, fontWeight:600, padding:"4px 8px" }}>Archive</button>
              }
            </div>
          ))}
        </div>
      </Modal>

      {/* List Editor Modal */}
      <Modal open={!!editList} onClose={()=>{ setEditList(null); setEditingItem(null); }} title={"Manage " + (editList?.title || "")}>
        {editList && <>
          <div style={{ display:"flex", gap:8, marginBottom:16 }}>
            <input style={{...inp, flex:1}} value={newItem} onChange={e=>setNewItem(e.target.value)} placeholder={`Add new ${editList.title.toLowerCase().slice(0,-1)}...`} onKeyDown={e=>e.key==="Enter"&&addToList()}/>
            <button onClick={addToList} disabled={listBusy||!newItem.trim()} style={{ ...btnP, opacity:(newItem.trim()&&!listBusy)?1:.5 }}>Add</button>
          </div>
          <p style={{ fontSize:12, color:B.textMid, margin:"-6px 0 12px" }}>{editList.key === 'ministries'
            ? "Renaming one also updates the items, supplies, reservations, people, managers and task templates that use it. Tasks and past activity keep the old name."
            : "Renaming one also updates everything that uses it."}</p>
          {listNote && <p role="status" style={{ fontSize:13, color:B.teal, fontWeight:600, margin:"0 0 12px" }}>{listNote}</p>}
          <div style={{ display:"flex", flexDirection:"column", gap:6, maxHeight:400, overflowY:"auto" }}>
            {listItems.map(item => (
              <div key={item} style={{ display:"flex", alignItems:"center", gap:8, padding:"6px 10px 6px 14px", borderRadius:8, background:B.warmGray }}>
                {editingItem === item ? (
                  <>
                    <input autoFocus style={{...inp, flex:1, padding:"5px 10px", fontSize:14}} value={editingValue} onChange={e=>setEditingValue(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter") saveEditingItem(); if(e.key==="Escape") setEditingItem(null); }}/>
                    <button onClick={saveEditingItem} disabled={listBusy} style={{ ...btnP, padding:"5px 12px", fontSize:12, opacity:listBusy?.5:1 }}>{listBusy ? "Saving…" : "Save"}</button>
                    <button disabled={listBusy} onClick={()=>setEditingItem(null)} style={{ ...btnS, padding:"5px 12px", fontSize:12 }}>Cancel</button>
                  </>
                ) : (
                  <>
                    <span style={{ flex:1, fontSize:14 }}>{item}</span>
                    <button disabled={listBusy} onClick={()=>{ setEditingItem(item); setEditingValue(item); }} style={{ background:"none", border:"none", color:B.teal, cursor:"pointer", fontSize:13, padding:"2px 6px", fontWeight:600 }}>Edit</button>
                    <button disabled={listBusy} aria-label={`Remove ${item}`} onClick={()=>removeFromList(item)} style={{ background:"none", border:"none", color:B.red, cursor:"pointer", fontSize:16, padding:"2px 6px" }}>&times;</button>
                  </>
                )}
              </div>
            ))}
          </div>
          {listItems.length === 0 && <p style={{ color:B.textLight, fontSize:14, textAlign:"center", padding:20 }}>No items yet. Add some above.</p>}
        </>}
      </Modal>
      <ConfirmHost />
      {undo && <UndoToast {...undo} onDismiss={() => setUndo(null)} />}
    </div>
  );
}
