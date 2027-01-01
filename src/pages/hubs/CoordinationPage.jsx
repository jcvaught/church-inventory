import { useState, useMemo, useContext } from 'react';
import { B, f1, inp, btnP, btnS } from '../../components/brand/tokens.js';
import { Modal } from '../../components/primitives/Modal.jsx';
import { FF } from '../../components/primitives/FF.jsx';
import { useConfirm } from '../../components/primitives/ConfirmDialog.jsx';
import { useFlash, FlashToast } from '../../components/primitives/FlashToast.jsx';
import { Stat } from '../../components/primitives/Stat.jsx';
import { StatusDot } from '../../components/primitives/StatusDot.jsx';
import { MobileCtx } from '../../hooks/useMobile.js';
import { localDateStr } from '../../utils/date.js';
import { itemStock, stockBadge, wholeUnits } from '../../lib/itemStock.js';
import { bundleLine } from '../../lib/equipmentBooking.js';

export function CoordinationPage({ store, userProfile }) {
  const {
    items, bundles, notificationConfig, settings, config,
    addBundle, updateBundle, deleteBundle, updateNotificationConfig,
    checkOutItem,
  } = store;
  const isMobile = useContext(MobileCtx);

  const isAdmin = userProfile?.role === 'admin';
  const isManager = userProfile?.role === 'manager';
  const canManageBundles = isAdmin || isManager;
  const userId = userProfile?.id || userProfile?.uid;
  const userName = userProfile?.name || 'Unknown';
  const activeItems = useMemo(() => items.filter(i => i.status !== 'Disposed'), [items]);
  const ministries = settings?.ministries || [];
  const today = localDateStr(new Date());

  const { msg, flash, flashError, clearFlash } = useFlash();
  const { confirm, ConfirmHost } = useConfirm();

  // ── Bundle modal state ──
  const [showBundleModal, setShowBundleModal] = useState(false);
  const [editBundle, setEditBundle] = useState(null);
  const [bundleForm, setBundleForm] = useState({ name: '', description: '', items: [] });
  const [bundleItemSearch, setBundleItemSearch] = useState('');
  const [savingBundle, setSavingBundle] = useState(false);

  // ── Checkout modal state ──
  const [checkoutBundle, setCheckoutBundle] = useState(null);
  const [coForm, setCoForm] = useState({ person: '', purpose: '', ministry: '', date: today, returnDate: '' });
  const [checkingOut, setCheckingOut] = useState(false);
  // Units already taken by this checkout (docId → count). After a partial failure the form
  // stays open, and trying again must not check these out twice.
  const [taken, setTaken] = useState({});
  // Snapshot of which bundle items were available when the modal opened so we can
  // surface a "{X} item(s) became unavailable" banner if state changes mid-flow.
  // `items` is already a live Firestore subscription, so re-renders happen for free.
  // Captured imperatively in openCheckout() rather than via effect to avoid the
  // "setState in effect" cascading-renders warning.
  const [initialAvail, setInitialAvail] = useState({});

  // ── Notification form state ──
  const [notifForm, setNotifForm] = useState(null);
  const [savingNotif, setSavingNotif] = useState(false);

  // ── Bundle helpers ──
  const isAvailable = (item) => !!item && itemStock(item).free > 0;
  const lineFor = (bi) => {
    const item = activeItems.find(i => i._docId === bi.docId);
    return { ...bi, item, ...bundleLine(bi, item) };
  };
  // "14 of 20 free" when several are wanted; a single one says why it is not free.
  const shortText = ({ item, need, free }) => (need > 1 ? `${free} of ${need} free` : stockBadge(item).label);
  const howMany = (n, text) => (n > 1 ? `${text} × ${n}` : text);
  // The number typed for each ticked item; an item there is one of always counts as 1.
  // One whose quantity is below the saved number keeps its box, so it can be corrected.
  const bundleQty = (bi) => {
    const item = activeItems.find(i => i._docId === bi.docId);
    const most = item ? itemStock(item).quantity : null;
    const qty = bi.qty === undefined ? 1 : wholeUnits(bi.qty);
    return { qty, most, bad: !qty || (most !== null && qty > most) };
  };
  const bundleBad = bundleForm.items.some(bi => bundleQty(bi).bad);
  const setBundleItemQty = (docId, qty) =>
    setBundleForm(f => ({ ...f, items: f.items.map(i => (i.docId === docId ? { ...i, qty } : i)) }));

  function openCreateBundle() {
    setEditBundle(null);
    setBundleForm({ name: '', description: '', items: [] });
    setBundleItemSearch('');
    setShowBundleModal(true);
  }

  function openEditBundle(b) {
    setEditBundle(b);
    setBundleForm({ name: b.name, description: b.description || '', items: [...(b.items || [])] });
    setBundleItemSearch('');
    setShowBundleModal(true);
  }

  function toggleBundleItem(item) {
    const already = bundleForm.items.some(i => i.docId === item._docId);
    if (already) {
      setBundleForm(f => ({ ...f, items: f.items.filter(i => i.docId !== item._docId) }));
    } else {
      setBundleForm(f => ({
        ...f,
        items: [...f.items, { docId: item._docId, itemId: item.itemId, description: item.description, location: item.location || '' }]
      }));
    }
  }

  async function handleSaveBundle() {
    if (!bundleForm.name.trim() || bundleForm.items.length === 0 || bundleBad) return;
    const bundleItems = bundleForm.items.map(bi => ({ ...bi, qty: bundleQty(bi).qty }));
    setSavingBundle(true);
    try {
      if (editBundle) {
        const saved = await updateBundle(editBundle._docId, {
          name: bundleForm.name.trim(),
          description: bundleForm.description.trim(),
          items: bundleItems
        });
        if (!saved) { setSavingBundle(false); return; } // the store already said why; keep the form
        flash('Bundle updated!');
      } else {
        const saved = await addBundle(
          { name: bundleForm.name.trim(), description: bundleForm.description.trim(), items: bundleItems },
          userId, userName
        );
        if (!saved) { setSavingBundle(false); return; }
        flash('Bundle created!');
      }
      setShowBundleModal(false);
    } catch (e) { flashError('Error: ' + e.message); }
    setSavingBundle(false);
  }

  async function handleDeleteBundle(b) {
    const ok = await confirm({
      title: 'Delete bundle?',
      message: <>Delete bundle <strong>{b.name}</strong>. The items in it stay in inventory; only the bundle grouping is removed.</>,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    if (await deleteBundle(b._docId)) flash('Bundle deleted.');
  }

  function openCheckout(b) {
    setCheckoutBundle(b);
    setTaken({});
    setCoForm({ person: userName, purpose: '', ministry: '', date: today, returnDate: '' });
    const map = {};
    (b.items || []).forEach(bi => {
      const item = activeItems.find(i => i._docId === bi.docId);
      map[bi.docId] = isAvailable(item);
    });
    setInitialAvail(map);
  }

  async function handleCheckoutBundle() {
    if (!checkoutBundle || !coForm.person.trim() || !coForm.date) return;
    if (coForm.returnDate && coForm.returnDate < coForm.date) { flashError('Return date cannot be before the check-out date.'); return; }
    setCheckingOut(true);
    try {
      const done = { ...taken };
      const short = [];
      let skipped = 0;
      let failed = 0;
      for (const bi of (checkoutBundle.items || [])) {
        if (done[bi.docId]) continue; // went out on an earlier try
        const { need, take } = lineFor(bi);
        if (!take) { skipped++; continue; }
        const ok = await checkOutItem(bi.docId, {
          itemId: bi.itemId,
          qty: take,
          person: coForm.person,
          purpose: coForm.purpose || checkoutBundle.name,
          ministry: coForm.ministry,
          date: coForm.date,
          returnDate: coForm.returnDate,
        }, userId, userName);
        if (!ok) { failed++; continue; }
        done[bi.docId] = take;
        setTaken({ ...done });
        if (take < need) short.push(`${take} of ${need} ${bi.description}`);
      }
      const checkedOut = Object.keys(done).length;
      const summary = `Checked out ${checkedOut} item${checkedOut !== 1 ? 's' : ''}${skipped > 0 ? ` (${skipped} skipped — unavailable)` : ''}${short.length ? `, with only ${short.join(', ')}` : ''}`;
      // The form stays open to retry; what already went out is marked and left alone.
      if (failed > 0 || checkedOut === 0) flashError(`${summary}.${failed > 0 ? ` ${failed} could not be checked out.` : ''}`);
      else { flash(`${summary}.`); setCheckoutBundle(null); }
    } catch (e) { flashError('Error: ' + e.message); }
    setCheckingOut(false);
  }

  // ── Notification helpers ──
  function openNotifEdit() {
    setNotifForm({ enabled: notificationConfig?.enabled || false });
  }

  async function handleSaveNotif() {
    if (!notifForm) return;
    setSavingNotif(true);
    await updateNotificationConfig({ ...notificationConfig, enabled: notifForm.enabled });
    setNotifForm(null);
    flash('Notification settings saved!');
    setSavingNotif(false);
  }

  // ── Derived ──
  const filteredItemsForBundle = useMemo(() => {
    const q = bundleItemSearch.toLowerCase();
    if (!q) return activeItems;
    return activeItems.filter(i =>
      i.description?.toLowerCase().includes(q) ||
      i.itemId?.toLowerCase().includes(q) ||
      i.location?.toLowerCase().includes(q)
    );
  }, [activeItems, bundleItemSearch]);

  const notifActive = notificationConfig?.enabled;

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <h2 style={{ fontFamily: f1, fontSize: 22, fontWeight: 700, color: B.navy, margin: 0 }}>Coordination Hub</h2>
        {canManageBundles && <button onClick={openCreateBundle} style={btnP}>+ New Bundle</button>}
      </div>

      <FlashToast msg={msg} onClose={clearFlash} />

      {/* Stats */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 28 }}>
        <Stat label="Bundles" value={bundles.length} icon="📦" color={B.navy} />
        <Stat label="Items in Bundles" value={bundles.reduce((s, b) => s + (b.items || []).length, 0)} icon="🧩" color={B.teal} />
        <Stat label="Notifications" value={notifActive ? 'On' : 'Off'} icon="📧" color={notifActive ? B.teal : B.textLight} />
      </div>

      {/* ═══ BUNDLES ═══ */}
      <div style={{ marginBottom: 36 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 16 }}>
          <h3 style={{ fontFamily: f1, fontSize: 16, fontWeight: 700, color: B.navy, margin: 0 }}>Checkout Bundles</h3>
          <span style={{ fontSize: 13, color: B.textLight }}>Pre-defined item groups for one-click checkout</span>
        </div>

        {bundles.length === 0 ? (
          <div style={{ background: B.white, borderRadius: 18, padding: '44px 32px', border: '1px solid ' + B.sand, textAlign: 'center' }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📦</div>
            <p style={{ color: B.textLight, margin: '0 0 20px', fontSize: 15 }}>No bundles yet. Create one to speed up common setups like "Sunday Morning AV" or "Youth Room Pack."</p>
            {canManageBundles && <button onClick={openCreateBundle} style={btnP}>+ Create Your First Bundle</button>}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(310px,1fr))', gap: 16 }}>
            {bundles.map(b => {
              const totalCount = (b.items || []).length;
              const lines = (b.items || []).map(lineFor);
              const availCount = lines.filter(l => l.take === l.need).length;
              const allAvail = availCount === totalCount;
              const noneAvail = lines.every(l => !l.take);
              return (
                <div key={b._docId} style={{ background: B.white, borderRadius: 14, padding: 20, border: '1px solid ' + B.sand, boxShadow: '0 1px 4px rgba(27,42,74,0.06)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: f1, fontWeight: 700, fontSize: 15, color: B.navy, marginBottom: 2 }}>{b.name}</div>
                      {b.description && <div style={{ fontSize: 13, color: B.textMid }}>{b.description}</div>}
                    </div>
                    {canManageBundles && (
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0, marginLeft: 8 }}>
                        <button onClick={() => openEditBundle(b)} style={{ ...btnS, padding: '5px 10px', fontSize: 12 }}>Edit</button>
                        <button onClick={() => handleDeleteBundle(b)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: B.textLight, fontSize: 18, lineHeight: 1, padding: '2px 4px' }} title="Delete">✕</button>
                      </div>
                    )}
                  </div>

                  {/* Item list */}
                  <div style={{ flex: 1 }}>
                    {lines.slice(0, 5).map(bi => {
                      const { item } = bi;
                      const avail = bi.take === bi.need;
                      return (
                        <div key={bi.docId} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '3px 0', color: avail ? B.textDark : B.textLight }}>
                          <span style={{ color: avail ? B.teal : bi.take ? B.gold : B.red, fontSize: 10 }}>●</span>
                          <span style={{ flex: 1 }}>{howMany(bi.need, bi.description)}</span>
                          <span style={{ fontFamily: 'monospace', color: B.textLight }}>{bi.itemId}</span>
                          {!avail && item && <span style={{ color: B.textLight, fontStyle: 'italic' }}>{shortText(bi)}</span>}
                          {!item && <span style={{ color: B.red, fontStyle: 'italic' }}>removed</span>}
                        </div>
                      );
                    })}
                    {totalCount > 5 && <div style={{ fontSize: 11, color: B.teal, fontWeight: 600, marginTop: 4, display: 'inline-block', background: B.tealPale, borderRadius: 10, padding: '2px 8px' }}>+{totalCount - 5} more</div>}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4, borderTop: '1px solid ' + B.sand }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: allAvail ? B.teal : B.gold }}>
                      {availCount}/{totalCount} available
                    </span>
                    <button
                      onClick={() => openCheckout(b)}
                      disabled={noneAvail}
                      style={{ ...btnP, padding: '7px 14px', fontSize: 12, opacity: noneAvail ? 0.4 : 1 }}
                    >
                      Check Out Bundle
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ═══ EMAIL NOTIFICATIONS ═══ */}
      {isAdmin && (
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 16 }}>
            <h3 style={{ fontFamily: f1, fontSize: 16, fontWeight: 700, color: B.navy, margin: 0 }}>Email Notifications</h3>
            <span style={{ fontSize: 13, color: B.textLight }}>Reservation approvals and denials, ticket and task assignments, and job reminders and cancellations</span>
          </div>

          <div style={{ background: B.white, borderRadius: 14, padding: 24, border: '1px solid ' + B.sand }}>
            {notifForm ? (
              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, cursor: 'pointer' }}>
                  <input type="checkbox" checked={notifForm.enabled} onChange={e => setNotifForm(f => ({ ...f, enabled: e.target.checked }))} style={{ width: 16, height: 16, cursor: 'pointer' }} />
                  <span style={{ fontSize: 14, color: B.textDark }}>Enable automatic email notifications</span>
                </label>
                <div style={{ fontSize: 13, color: B.textMid, marginBottom: 20, lineHeight: 1.6 }}>
                  When enabled, emails are sent automatically for: reservation approved/denied, maintenance ticket assigned, and new Job Hub announcements.
                </div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                  <button onClick={() => setNotifForm(null)} style={btnS}>Cancel</button>
                  <button onClick={handleSaveNotif} disabled={savingNotif} style={{ ...btnP, opacity: savingNotif ? 0.5 : 1 }}>
                    {savingNotif ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <StatusDot
                      color={notifActive ? B.teal : B.sand}
                      label={notifActive ? 'Notifications enabled' : 'Notifications disabled'}
                    />
                    <span style={{ fontWeight: 600, fontSize: 14, color: B.textDark }}>
                      {notifActive ? 'Notifications enabled' : 'Notifications disabled'}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: B.textLight }}>
                    {notifActive
                      ? 'Members receive emails when reservations are approved/denied, tickets are assigned, and announcements are posted.'
                      : 'Enable to auto-email members on reservation decisions, ticket assignments, and job announcements.'}
                  </div>
                </div>
                <button onClick={openNotifEdit} style={{ ...btnS, fontSize: 13, padding: '9px 18px' }}>Configure</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══ BUNDLE EDIT MODAL ═══ */}
      <Modal open={showBundleModal} onClose={() => setShowBundleModal(false)} title={editBundle ? 'Edit Bundle' : 'New Bundle'} wide>
        <FF label="Bundle Name" required>
          <input style={inp} value={bundleForm.name} onChange={e => setBundleForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Sunday Morning AV Setup" />
        </FF>
        <FF label="Description">
          <input style={inp} value={bundleForm.description} onChange={e => setBundleForm(f => ({ ...f, description: e.target.value }))} placeholder="Optional — what is this bundle for?" />
        </FF>
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: B.textMid, marginBottom: 8, fontFamily: f1 }}>
            Select Items <span style={{ color: B.textLight, fontWeight: 400 }}>({bundleForm.items.length} selected)</span>
          </div>
          <input
            style={{ ...inp, marginBottom: 8 }}
            value={bundleItemSearch}
            onChange={e => setBundleItemSearch(e.target.value)}
            placeholder="Search items..."
          />
          <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid ' + B.sand, borderRadius: 10 }}>
            {filteredItemsForBundle.length === 0 ? (
              <div style={{ padding: 16, color: B.textLight, fontSize: 13, textAlign: 'center' }}>No items match</div>
            ) : filteredItemsForBundle.map(item => {
              const entry = bundleForm.items.find(i => i.docId === item._docId);
              const checked = !!entry;
              const count = entry && bundleQty(entry);
              return (
                <div key={item._docId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 12px 0 0', background: checked ? B.tealPale : 'transparent', borderBottom: '1px solid ' + B.warmGray }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0 9px 12px', cursor: 'pointer', flex: 1, minWidth: 0 }}>
                  <input type="checkbox" checked={checked} onChange={() => toggleBundleItem(item)} style={{ cursor: 'pointer', flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 13, color: B.textDark }}>{item.description}</span>
                  <span style={{ fontSize: 11, fontFamily: 'monospace', color: B.textLight }}>{item.itemId}</span>
                  <span style={{ fontSize: 11, color: isAvailable(item) ? B.teal : B.textLight, fontWeight: 600 }}>{stockBadge(item).label}</span>
                </label>
                {count && (count.most > 1 || count.bad) && (
                  <input type="number" inputMode="numeric" min="1" max={count.most} step="1" aria-label={`How many ${item.description}`} aria-invalid={count.bad || undefined}
                    value={entry.qty ?? 1} onChange={e => setBundleItemQty(item._docId, e.target.value)}
                    style={{ ...inp, width: 76, padding: '6px 8px', flexShrink: 0, borderColor: count.bad ? B.red : undefined }} />
                )}
                </div>
              );
            })}
          </div>
        </div>
        {bundleBad && (
          <p role="alert" style={{ fontSize: 12, color: B.red, fontWeight: 600, margin: '0 0 10px' }}>
            {bundleForm.items.filter(bi => bundleQty(bi).bad).map(bi => `${bi.description}: enter ${bundleQty(bi).most === 1 ? '1' : `a number from 1${bundleQty(bi).most ? ` to ${bundleQty(bi).most}` : ''}`}`).join('. ')}.
          </p>
        )}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button onClick={() => setShowBundleModal(false)} style={btnS}>Cancel</button>
          <button
            onClick={handleSaveBundle}
            disabled={savingBundle || !bundleForm.name.trim() || bundleForm.items.length === 0 || bundleBad}
            style={{ ...btnP, opacity: (savingBundle || !bundleForm.name.trim() || bundleForm.items.length === 0 || bundleBad) ? 0.5 : 1 }}
          >
            {savingBundle ? 'Saving...' : editBundle ? 'Save Changes' : 'Create Bundle'}
          </button>
        </div>
      </Modal>

      {/* ═══ BUNDLE CHECKOUT MODAL ═══ */}
      <Modal open={!!checkoutBundle} onClose={() => setCheckoutBundle(null)} title={`Check Out: ${checkoutBundle?.name || ''}`} wide>
        {checkoutBundle && (() => {
          const checkableItems = (checkoutBundle.items || []).map(bi => {
            const line = lineFor(bi);
            return { ...line, out: taken[bi.docId], canCheckout: !taken[bi.docId] && line.take > 0 };
          });
          const totalCount = checkableItems.filter(i => !i.out).length;
          const availCount = checkableItems.filter(i => i.canCheckout).length;
          // Items that WERE available when this modal opened but no longer are.
          const lost = checkableItems.filter(bi => initialAvail[bi.docId] && !bi.out && !bi.canCheckout);
          return <>
            {lost.length > 0 && !checkingOut && (
              <div role="status" style={{ background:'#FEF3E8', border:'1px solid #F59E42', borderRadius:10, padding:'10px 14px', marginBottom:12, fontSize:13, color:'#9A5E10', fontFamily:f1 }}>
                <strong>Heads up:</strong> {lost.length} item{lost.length !== 1 ? 's' : ''} became unavailable while you were here ({lost.map(l => l.itemId || l.description).join(', ')}). The button below reflects the new count.
              </div>
            )}
            {/* Item status summary */}
            <div style={{ background: B.warmGray, borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: B.textLight, textTransform: 'uppercase', letterSpacing: 0.8, fontFamily: f1, marginBottom: 8 }}>
                Items ({availCount}/{totalCount} available)
              </div>
              {checkableItems.map(bi => (
                <div key={bi.docId} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '2px 0', color: bi.canCheckout ? B.textDark : B.textLight }}>
                  <span style={{ color: bi.canCheckout || bi.out ? B.teal : B.red }}>{bi.canCheckout || bi.out ? '✓' : '✕'}</span>
                  <span>{howMany(bi.need, bi.description)}</span>
                  {bi.out && <span style={{ fontStyle: 'italic' }}>({bi.need > 1 ? `${bi.out} already checked out` : 'already checked out'})</span>}
                  {bi.canCheckout && bi.take < bi.need && <span style={{ fontStyle: 'italic', color: '#96750E' }}>({bi.free} of {bi.need} free — will take {bi.take})</span>}
                  {!bi.canCheckout && !bi.out && <span style={{ fontStyle: 'italic' }}>({bi.item ? shortText(bi) : 'not found'} — will skip)</span>}
                </div>
              ))}
            </div>
            {/* Once part of the bundle is out, the rest must go to the same person on the same dates. */}
            <fieldset disabled={Object.keys(taken).length > 0} style={{ border: 'none', margin: 0, padding: 0, minWidth: 0, display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 14 }}>
              <FF label="Person" required>
                <input style={{ ...inp, borderColor: !coForm.person.trim() ? B.red : undefined }} value={coForm.person} onChange={e => setCoForm(f => ({ ...f, person: e.target.value }))} placeholder="Who is checking out?" />
                {!coForm.person.trim() && <div style={{ fontSize: 12, color: B.red, marginTop: 4 }}>Person is required</div>}
              </FF>
              <FF label="Ministry">
                <select style={{ ...inp, cursor: 'pointer' }} value={coForm.ministry} onChange={e => setCoForm(f => ({ ...f, ministry: e.target.value }))}>
                  <option value="">—</option>
                  {ministries.map(m => <option key={m}>{m}</option>)}
                </select>
              </FF>
              <FF label="Purpose">
                <input style={inp} value={coForm.purpose} onChange={e => setCoForm(f => ({ ...f, purpose: e.target.value }))} placeholder={checkoutBundle.name} />
              </FF>
              <div />
              <FF label="Date" required>
                <input type="date" style={{ ...inp, borderColor: !coForm.date ? B.red : undefined }} value={coForm.date} onChange={e => setCoForm(f => ({ ...f, date: e.target.value }))} />
                {!coForm.date && <div style={{ fontSize: 12, color: B.red, marginTop: 4 }}>Date is required</div>}
              </FF>
              <FF label="Expected Return">
                <input type="date" style={inp} value={coForm.returnDate} onChange={e => setCoForm(f => ({ ...f, returnDate: e.target.value }))} />
              </FF>
            </fieldset>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8 }}>
              <button onClick={() => setCheckoutBundle(null)} style={btnS}>Cancel</button>
              <button
                onClick={handleCheckoutBundle}
                disabled={checkingOut || !coForm.person.trim() || !coForm.date || availCount === 0}
                style={{ ...btnP, opacity: (checkingOut || !coForm.person.trim() || !coForm.date || availCount === 0) ? 0.5 : 1 }}
              >
                {checkingOut ? 'Checking out...' : `Check Out ${availCount} Item${availCount !== 1 ? 's' : ''}`}
              </button>
            </div>
          </>;
        })()}
      </Modal>
      <ConfirmHost />
    </div>
  );
}
