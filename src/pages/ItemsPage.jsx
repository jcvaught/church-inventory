import { useState, useEffect, useRef, useContext, useMemo } from 'react';
import { storage, app } from '../firebase.js';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { B, f1, inp, btnP, btnS, btnD } from '../components/brand/tokens.js';
import { MobileCtx } from '../hooks/useMobile.js';
import { Modal, isModalOpen } from '../components/primitives/Modal.jsx';
import { PhotoPicker } from '../components/primitives/PhotoPicker.jsx';
import { FF } from '../components/primitives/FF.jsx';
import { Badge } from '../components/primitives/Badge.jsx';
import { useFlash, FlashToast } from '../components/primitives/FlashToast.jsx';
import { useConfirm } from '../components/primitives/ConfirmDialog.jsx';
import { UndoToast } from '../components/primitives/UndoToast.jsx';
import { EmojiIcon } from '../components/primitives/EmojiIcon.jsx';
import { resizeImageForUpload } from '../utils/imageResize.js';
import { printLabel, printInventory } from '../utils/print.js';
import { exportItemsCSV } from '../utils/csv.js';
import { localDateStr } from '../utils/date.js';
import { canManageItem } from '../utils/roleHelpers.js';
import { ITEM_STATUS } from '../utils/constants.js';
import { parseCount } from '../lib/supplyStock.js';
import { matchesSearch, liveFilter, locationForSpace, generateId, canonicalSpot, placeText, changedPlace } from '../lib/inventoryView.js';
import { itemStock, stockBadge, stockBreakdown, hasStatus, overdueLoans, wholeUnits } from '../lib/itemStock.js';
import { SpotField } from '../components/SpotField.jsx';
import { LoanList, ReturnDialog, DueDateDialog, RepairedDialog, QtyField } from '../components/ItemLoans.jsx';
import { useRecordHistory } from '../hooks/useRecordHistory.js';
import { formatPhone } from '../utils/phone.js';
// qrcode imported dynamically in the QR-generation effect below — keeps it out of the main bundle.

const FILTER_STATUSES = [ITEM_STATUS.AVAILABLE, ITEM_STATUS.CHECKED_OUT, ITEM_STATUS.IN_USE, ITEM_STATUS.UNDER_REPAIR];
const RETIRE_REASONS = { Broken:'Broken beyond repair', Obsolete:'Obsolete / Replaced', Lost:'Lost or Missing', Donated:'Donated', Sold:'Sold', Other:'Other' };
const fieldLabel = { fontSize:11, color:B.textLight, fontWeight:600, textTransform:"uppercase", fontFamily:f1 };
function DetailField({ label, wide, children }) {
  return <div style={wide ? { gridColumn:"1/-1" } : undefined}><span style={fieldLabel}>{label}</span><div style={{ fontSize:14, marginTop:2, overflowWrap:"anywhere" }}>{children}</div></div>;
}

export function ItemsPage({ store, userProfile, scannedItemId, onScannedItemConsumed }) {
  const { items, itemsLoaded, supplies, settings, config, rooms, addItem, moveItemToSupply, updateItem, checkOutItem, returnItem, changeLoanDue, retireItem, unretireItem, markRepair, markRepaired, deleteItem, publicRequests, dismissPublicRequest, addListEntry } = store;
  const records = useMemo(() => [...items, ...supplies], [items, supplies]); // IDs and spots are shared by both lists
  const activeRooms = useMemo(() => (rooms || []).filter(r => r.active !== false), [rooms]);
  const _isMobile = useContext(MobileCtx);
  const activeItems = useMemo(() => items.filter(i => i.status !== ITEM_STATUS.DISPOSED), [items]);
  const disposedItems = useMemo(() => items.filter(i => i.status === ITEM_STATUS.DISPOSED), [items]);

  const [search, setSearch] = useState("");
  const [savedStatusFilter, setStatusFilter] = useState(() => localStorage.getItem('inv_statusFilter') || 'all');
  const [savedLocationFilter, setLocationFilter] = useState(() => localStorage.getItem('inv_locationFilter') || 'all');
  const [savedSpaceFilter, setSpaceFilter] = useState(() => localStorage.getItem('inv_spaceFilter') || 'all');
  const [savedMinistryFilter, setMinistryFilter] = useState(() => localStorage.getItem('inv_ministryFilter') || 'all');
  const [savedTagFilter, setTagFilter] = useState(() => localStorage.getItem('inv_tagFilter') || 'all');
  const [showDisposed, setShowDisposed] = useState(false);
  const locations = settings?.locations || [];
  const ministries = settings?.ministries || [];
  const tagOptions = settings?.tags || [];
  const statusFilter = liveFilter(savedStatusFilter, FILTER_STATUSES, 'all');
  const locationFilter = liveFilter(savedLocationFilter, locations, 'all');
  const spaceFilter = liveFilter(savedSpaceFilter, activeRooms.map(x => x._docId), 'all');
  const ministryFilter = liveFilter(savedMinistryFilter, ministries, 'all');
  const tagFilter = liveFilter(savedTagFilter, tagOptions, 'all');

  function setLocation(v) { setLocationFilter(v); localStorage.setItem('inv_locationFilter', v); }
  function setSpace(v) { setSpaceFilter(v); localStorage.setItem('inv_spaceFilter', v); }
  function setMinistry(v) { setMinistryFilter(v); localStorage.setItem('inv_ministryFilter', v); }
  function setTag(v) { setTagFilter(v); localStorage.setItem('inv_tagFilter', v); }
  function setStatus(v) { setStatusFilter(v); localStorage.setItem('inv_statusFilter', v); }

  // Role helpers (needed in useEffect dep arrays — must be before any useEffect)
  const isAdmin = userProfile?.role === "admin";
  const isManager = userProfile?.role === "manager";

  // Modals — single state: { type: 'add'|'edit'|'checkout'|'return'|'due'|'repair'|'repaired'|'retire'|'detail', item: obj|null, loanId? }
  const [activeModal, setActiveModal] = useState(null);
  const [detailQrUrl, setDetailQrUrl] = useState('');
  const showAdd      = activeModal?.type === 'add';
  const showEdit     = activeModal?.type === 'edit'     ? activeModal.item : null;
  // Stock dialogs follow the live record, so they show the units free now, not when opened.
  const liveModal    = (type) => (activeModal?.type === type ? items.find(i => i._docId === activeModal.item._docId) || activeModal.item : null);
  const showCheckOut = liveModal('checkout');
  const showReturn   = liveModal('return');
  const showDue      = liveModal('due');
  const showRepair   = liveModal('repair');
  const showRepaired = liveModal('repaired');
  const showRetire   = liveModal('retire');
  const retireStock  = showRetire && itemStock(showRetire);
  // The detail window follows the live record; the opened copy is only for one that was deleted.
  const openedDetail = activeModal?.type === 'detail'   ? activeModal.item : null;
  const liveDetail   = openedDetail && items.find(i => i._docId === openedDetail._docId);
  const showDetail   = liveDetail || openedDetail;
  const detailStock  = showDetail ? itemStock(showDetail) : null;
  const detailLoan   = detailStock?.loans[0];

  // Bulk selection (needed in useEffect dep arrays — must be before any useEffect)
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkModal, setBulkModal] = useState(null); // 'coWarn'|'co'|'retWarn'|'ret'|'loc'
  const [bulkData, setBulkData] = useState({ coItems: [], coQty: {}, retItems: [], skipped: 0, shared: 0, retCondition: 'Good', newLoc: '', newSpot: '' });
  const bulkCoItems      = bulkData.coItems;
  const bulkCoQty        = bulkData.coQty; // units per item, asked for when there are several
  const bulkRetItems     = bulkData.retItems;
  const bulkSkipped      = bulkData.skipped;
  const bulkRetCondition = bulkData.retCondition;
  const bulkNewLoc       = bulkData.newLoc;
  const bulkNewSpot      = bulkData.newSpot;

  useEffect(() => {
    if (!showDetail) { setDetailQrUrl(''); return; }
    const itemUrl = window.location.origin + window.location.pathname.replace(/\/+$/, '') + '?item=' + encodeURIComponent(showDetail.itemId);
    let cancelled = false;
    import('qrcode').then(({ default: QRCode }) => {
      if (cancelled) return;
      QRCode.toDataURL(itemUrl, { width: 200, margin: 2 }).then((u) => { if (!cancelled) setDetailQrUrl(u); }).catch(() => { if (!cancelled) setDetailQrUrl(''); });
    }).catch(() => { if (!cancelled) setDetailQrUrl(''); });
    return () => { cancelled = true; };
  }, [showDetail?.itemId]);

  // Open the item named by a camera scan, a ?item= link or global search
  useEffect(() => {
    if (!scannedItemId) return;
    const found = items.find(i => i.itemId === scannedItemId);
    if (!found && !itemsLoaded) return; // still loading or reconnecting: not missing yet
    if (found) { setActiveModal({ type: 'detail', item: found }); }
    else { flashError(`No item found with ID "${scannedItemId}". It may have been deleted, or its ID changed.`); }
    onScannedItemConsumed?.();
  }, [scannedItemId, items, itemsLoaded]);

  // Keyboard shortcuts: N = new item, / = focus search, Esc = leave Select mode.
  // An open dialog closes itself on Esc (Modal.jsx), so this must not act on that key press too.
  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (bulkMode && !e.defaultPrevented && !isModalOpen()) { setBulkMode(false); setSelectedIds(new Set()); }
        return;
      }
      if (isModalOpen()) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isAdmin || isManager) {
          setItemForm(emptyItem); setPhotoFile(null); setPhotoPreview(null); setShowFinancial(false); setIdTouched(false); setActiveModal({ type: 'add', item: null });
        }
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [bulkMode, isAdmin, isManager]);

  // Forms
  const emptyItem = { itemId:"", description:"", location:"", spot:"", roomDocId:"", roomName:"", ministry:"", quantity:"1", condition:"Good", notes:"", tags:[], purchaseDate:"", purchasePrice:"", warrantyExpiry:"", estimatedValue:"" };
  const [itemForm, setItemForm] = useState(emptyItem);
  const [idTouched, setIdTouched] = useState(false);
  const [coForm, setCoForm] = useState({ person:"", qty:"1", purpose:"", ministry:"", date:"", returnDate:"" });
  const [repairForm, setRepairForm] = useState({ qty:"1", issue:"", handler:"", expectedDate:"" });
  const [retireForm, setRetireForm] = useState({ qty:"", source:"", reason:"Broken", date:"", notes:"", recoveryValue:"" });
  // With some in repair, the form asks which ones: 'free', 'repair' or 'all'. The choice made
  // when it opened stands, so a change by someone else is refused, not switched to other units.
  const retireSource = retireStock?.quantity > 1 ? retireForm.source : "";
  const retireMax = !retireStock ? 0 : retireSource === 'repair' ? retireStock.repairQty
    : retireSource === 'free' || retireStock.loaned || retireStock.repairQty ? retireStock.free : retireStock.quantity;
  const retireQty = !retireStock ? null : retireStock.quantity === 1 ? 1 : retireSource === 'all' ? retireStock.quantity : wholeUnits(retireForm.qty);
  const cannotRetire = !!retireStock && (!retireQty || (retireStock.quantity === 1 || retireSource === 'all' ? retireStock.loaned > 0 : retireQty > retireMax));
  const [saving, setSaving] = useState(false);
  const { msg, flash, flashError, clearFlash } = useFlash();
  const [undo, setUndo] = useState(null);
  const { confirm, ConfirmHost } = useConfirm();
  const [showMoveToSupply, setShowMoveToSupply] = useState(null);
  const [moveSupplyForm, setMoveSupplyForm] = useState({ supplyId:"", quantity:"1", minQuantity:"5", unit:"each" });
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [showFinancial, setShowFinancial] = useState(false);
  const [identifying, setIdentifying] = useState(false);
  const searchRef = useRef(null);

  const userId = userProfile?.id || userProfile?.uid;
  const userName = userProfile?.name ?? '';

  // Filter logic
  const shownItems = showDisposed ? disposedItems : activeItems;
  const displayItems = useMemo(() => shownItems.filter(item => {
    if (!matchesSearch(item, search)) return false;
    if (!showDisposed && statusFilter !== "all" && !hasStatus(item, statusFilter)) return false;
    if (locationFilter !== "all" && item.location !== locationFilter) return false;
    if (spaceFilter !== "all" && item.roomDocId !== spaceFilter) return false;
    if (ministryFilter !== "all" && item.ministry !== ministryFilter) return false;
    if (tagFilter !== "all" && !(item.tags || []).includes(tagFilter)) return false;
    return true;
  }), [showDisposed, shownItems, search, statusFilter, locationFilter, spaceFilter, ministryFilter, tagFilter]);

  // Bulk actions cover everything selected, including rows a search or filter now
  // hides, and forget records that someone else has since deleted or retired.
  const selectedItems = shownItems.filter(i => selectedIds.has(i._docId));
  const hiddenSelected = selectedItems.filter(i => !displayItems.includes(i)).length;
  const history = useRecordHistory(store, showDetail, showDetail?.itemId);

  // Helpers

  // Link an item to a reservable Space (room-scoped inventory). Denormalizes the
  // room name for display/CSV; may fill a blank Location (locationForSpace).
  function handleSelectSpace(docId) {
    const room = activeRooms.find(r => r._docId === docId);
    setItemForm(f => ({ ...f, roomDocId: docId, roomName: room?.name || "", location: locationForSpace(f.location, room?.name, locations) }));
  }
  const today = localDateStr(new Date());

  // ── AI Item Identification ──
  async function handleIdentify() {
    if (!photoFile) return;
    setIdentifying(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = e => resolve(e.target.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(photoFile);
      });
      const identify = httpsCallable(getFunctions(app), 'identifyItem');
      const result = await identify({ imageBase64: base64, mediaType: photoFile.type || 'image/jpeg' });
      if (result.data?.description) {
        const desc = result.data.description;
        setItemForm(f => {
          const u = { ...f, description: desc };
          if (!idTouched) u.itemId = generateId(desc, records);
          return u;
        });
      } else {
        flashError('Could not identify item — try again or enter manually.');
      }
    } catch {
      flashError('Could not identify item — try again or enter manually.');
    }
    setIdentifying(false);
  }

  function exitBulkMode() { setBulkMode(false); setSelectedIds(new Set()); }
  function toggleSelect(docId) {
    setSelectedIds(prev => { const n = new Set(prev); n.has(docId) ? n.delete(docId) : n.add(docId); return n; });
  }

  // Close out a bulk action honestly: report what was saved, and leave only the
  // records that failed selected so they can be retried.
  function finishBulk(targets, results, doneText) {
    setSaving(false);
    setBulkModal(null);
    const failed = targets.filter((_, i) => !results[i]);
    if (!failed.length) { exitBulkMode(); flash(doneText); return; }
    setSelectedIds(new Set(failed.map(i => i._docId)));
    flashError(`${failed.length} of ${targets.length} item${targets.length !== 1 ? 's' : ''} could not be saved and ${failed.length !== 1 ? 'are' : 'is'} still selected.`);
  }

  // ── Bulk Checkout ──
  function startBulkCheckout() {
    const sel = selectedItems;
    const coable = sel.filter(i => itemStock(i).free > 0);
    setBulkData({ coItems: coable, coQty: {}, retItems: [], skipped: sel.length - coable.length, retCondition: 'Good', newLoc: '', newSpot: '' });
    setCoForm({ person:"", purpose:"", ministry:"", date:today, returnDate:"" });
    if (sel.length - coable.length > 0) setBulkModal('coWarn');
    else setBulkModal('co');
  }
  // One of a single item; of several, the number typed (null until it is usable).
  function bulkUnits(item) {
    const { quantity, free } = itemStock(items.find(i => i._docId === item._docId) || item);
    const qty = quantity === 1 ? 1 : wholeUnits(bulkCoQty[item._docId]);
    return qty && (quantity === 1 || qty <= free) ? qty : null;
  }
  // Anything taken by someone else while the form is open is left out, and the form says so.
  const stockNow = (item) => itemStock(items.find(i => i._docId === item._docId) || item);
  const noneFree = (item) => stockNow(item).free < 1;
  const bulkCoReady = bulkCoItems.filter(i => !noneFree(i));
  const cannotBulkCheckout = saving || !coForm.person.trim() || !bulkCoReady.length || !bulkCoReady.every(bulkUnits);
  async function handleBulkCheckout() {
    if (!bulkCoReady.every(bulkUnits)) { flashError('Enter how many of each to check out.'); return; }
    if (!coForm.person.trim()) { flashError('Please enter who is checking out the items.'); return; }
    if (coForm.returnDate && coForm.date && coForm.returnDate < coForm.date) { flashError('Return date cannot be before checkout date.'); return; }
    if (!await confirm({
      title: 'Check out items?',
      message: `Check out ${bulkCoReady.length} item${bulkCoReady.length !== 1 ? 's' : ''}?`,
      confirmLabel: 'Check out',
    })) return;
    setSaving(true);
    const results = await Promise.all(bulkCoReady.map(item =>
      checkOutItem(item._docId, { itemId:item.itemId, qty:bulkUnits(item), person:coForm.person.trim(), purpose:coForm.purpose.trim(), ministry:coForm.ministry, date:coForm.date, returnDate:coForm.returnDate }, userId, userName)
    ));
    finishBulk(bulkCoReady, results, `${bulkCoReady.length} item${bulkCoReady.length !== 1 ? 's' : ''} checked out.`);
  }

  // ── Bulk Return ──
  function startBulkReturn() {
    const sel = selectedItems;
    // An item several people have needs someone to say whose is back, so it is skipped here.
    const retable = sel.filter(i => itemStock(i).loans.length === 1);
    const shared = sel.filter(i => itemStock(i).loans.length > 1).length;
    setBulkData(d => ({ ...d, retItems: retable, skipped: sel.length - retable.length - shared, shared, retCondition: 'Good' }));
    if (sel.length > retable.length) setBulkModal('retWarn');
    else setBulkModal('ret');
  }
  async function handleBulkReturn() {
    if (!await confirm({
      title: 'Return items?',
      message: `Return ${bulkRetItems.length} item${bulkRetItems.length !== 1 ? 's' : ''}?`,
      confirmLabel: 'Return',
    })) return;
    setSaving(true);
    const results = await Promise.all(bulkRetItems.map(item =>
      returnItem(item._docId, { itemId:item.itemId, loanId:itemStock(item).loans[0].id, condition:bulkRetCondition }, userId, userName)
    ));
    finishBulk(bulkRetItems, results, `${bulkRetItems.length} item${bulkRetItems.length !== 1 ? 's' : ''} returned${bulkRetCondition === 'Damaged' ? ' and moved to Under Repair' : ''}.`);
  }

  // ── Bulk Location ──
  async function handleBulkLocation() {
    if (!bulkNewLoc) { flashError('Please select a location.'); return; }
    const sel = selectedItems;
    // The old shelf means nothing in the new place, so a blank spot clears it.
    const spot = canonicalSpot(bulkNewSpot, records, bulkNewLoc, sel.map(i => i._docId));
    const place = placeText({ location: bulkNewLoc, spot });
    const losing = spot ? 0 : sel.filter(i => i.spot).length;
    if (!await confirm({
      title: 'Move items?',
      message: `Move ${sel.length} item${sel.length !== 1 ? 's' : ''} to "${place}"?${losing ? ` The old spot will be cleared on ${losing} of them.` : ''}`,
      confirmLabel: 'Move',
    })) return;
    setSaving(true);
    const results = await Promise.all(sel.map(item =>
      updateItem(item._docId, { location:bulkNewLoc, spot }, userId, userName, item)
    ));
    finishBulk(sel, results, `${sel.length} item${sel.length !== 1 ? 's' : ''} moved to ${place}.`);
  }

  // ── Bulk Export ──
  function handleBulkExport() { exportItemsCSV(selectedItems); }

  // ── Add Item ──
  async function handleAdd() {
    if (!itemForm.itemId.trim() || !itemForm.description.trim()) return;
    if (itemForm.itemId.trim().length < 3) { flashError("Item ID must be at least 3 characters."); return; }
    const duplicate = items.find(i => i.itemId === itemForm.itemId.trim());
    if (duplicate) { flashError(`Item ID "${itemForm.itemId.trim()}" already exists. Use a unique ID.`); return; }
    const quantity = wholeUnits(itemForm.quantity);
    if (!quantity) { flashError("Quantity must be a whole number of 1 or more."); return; }
    setSaving(true);
    let photoUrl = "";
    if (photoFile) {
      try {
        const resized = await resizeImageForUpload(photoFile);
        const sRef = storageRef(storage, `churches/${userProfile.churchId}/items/${itemForm.itemId.trim()}-${Date.now()}`);
        await uploadBytes(sRef, resized, { contentType: 'image/jpeg' });
        photoUrl = await getDownloadURL(sRef);
      } catch {
        setPhotoFile(null);
        setPhotoPreview(null);
        setSaving(false);
        flashError('Photo upload failed. Remove the photo or try a smaller image, then save again.');
        return;
      }
    }
    const ok = await addItem({
      itemId: itemForm.itemId.trim(),
      description: itemForm.description.trim(),
      location: itemForm.location,
      spot: canonicalSpot(itemForm.spot, records, itemForm.location),
      roomDocId: itemForm.roomDocId || "",
      roomName: itemForm.roomName || "",
      ministry: itemForm.ministry,
      quantity,
      status: ITEM_STATUS.AVAILABLE,
      condition: itemForm.condition || "Good",
      notes: itemForm.notes,
      tags: itemForm.tags || [],
      photoUrl,
      assignedTo: "",
      checkOutDate: "",
      expectedReturn: "",
      purchaseDate: itemForm.purchaseDate || null,
      purchasePrice: itemForm.purchasePrice !== "" ? Number(itemForm.purchasePrice) : null,
      warrantyExpiry: itemForm.warrantyExpiry || null,
      estimatedValue: itemForm.estimatedValue !== "" ? Number(itemForm.estimatedValue) : null,
    }, userId, userName);
    if (!ok) { setSaving(false); return; } // the store already said why; keep the form
    setActiveModal(null);
    setItemForm(emptyItem);
    setPhotoFile(null);
    setPhotoPreview(null);
    setSaving(false);
    flash("Item added to inventory!");
  }

  // ── Edit Item ──
  async function handleEdit() {
    if (!showEdit) return;
    if (!itemForm.description.trim()) { flashError("Description is required."); return; }
    if (itemForm.itemId.trim().length < 3) { flashError("Item ID must be at least 3 characters."); return; }
    const duplicate = items.find(i => i.itemId === itemForm.itemId.trim() && i._docId !== showEdit._docId);
    if (duplicate) { flashError(`Item ID "${itemForm.itemId.trim()}" is already used by another item.`); return; }
    const quantity = wholeUnits(itemForm.quantity);
    if (!quantity) { flashError("Quantity must be a whole number of 1 or more."); return; }
    setSaving(true);
    let photoUrl = photoPreview ? (showEdit.photoUrl || "") : ""; // the × on the preview removes it
    if (photoFile) {
      try {
        const resized = await resizeImageForUpload(photoFile);
        const sRef = storageRef(storage, `churches/${userProfile.churchId}/items/${itemForm.itemId.trim()}-${Date.now()}`);
        await uploadBytes(sRef, resized, { contentType: 'image/jpeg' });
        photoUrl = await getDownloadURL(sRef);
      } catch {
        setSaving(false);
        flashError('Photo upload failed, so nothing was saved. Try a smaller image, or close and reopen Edit to save without it.');
        return;
      }
    }
    const ok = await updateItem(showEdit._docId, changedPlace({
      itemId: itemForm.itemId.trim(),
      description: itemForm.description.trim(),
      location: itemForm.location,
      spot: canonicalSpot(itemForm.spot, records, itemForm.location, [showEdit._docId]),
      roomDocId: itemForm.roomDocId || "",
      roomName: itemForm.roomName || "",
      ministry: itemForm.ministry,
      quantity, // the store checks a changed one against loans and repairs
      condition: itemForm.condition,
      notes: itemForm.notes,
      tags: itemForm.tags || [],
      photoUrl,
      purchaseDate: itemForm.purchaseDate || null,
      purchasePrice: itemForm.purchasePrice !== "" ? Number(itemForm.purchasePrice) : null,
      warrantyExpiry: itemForm.warrantyExpiry || null,
      estimatedValue: itemForm.estimatedValue !== "" ? Number(itemForm.estimatedValue) : null,
    }, showEdit), userId, userName, showEdit);
    if (!ok) { setSaving(false); return; } // the store already said why; keep the form
    setActiveModal(null);
    setPhotoFile(null);
    setPhotoPreview(null);
    setSaving(false);
    flash("Item updated!");
  }

  // ── Check Out ──
  async function handleCheckOut() {
    if (!showCheckOut || !coForm.person.trim()) return;
    const checkoutDate = coForm.date || today;
    if (coForm.returnDate && coForm.returnDate < checkoutDate) { flashError("Return date cannot be before the check-out date."); return; }
    const qty = wholeUnits(coForm.qty);
    if (!qty) { flashError("Enter how many to check out."); return; }
    setSaving(true);
    const ok = await checkOutItem(showCheckOut._docId, {
      itemId: showCheckOut.itemId,
      qty,
      person: coForm.person.trim(),
      purpose: coForm.purpose,
      ministry: coForm.ministry,
      date: coForm.date || today,
      returnDate: coForm.returnDate
    }, userId, userName);
    if (!ok) { setSaving(false); return; } // the store already said why; keep the form
    setActiveModal(null);
    setSaving(false);
    flash(qty > 1 ? `${qty} checked out!` : "Item checked out!");
  }

  // ── Return ──
  async function handleReturn(data, { qty, toRepair, single }) {
    if (!await returnItem(showReturn._docId, { itemId: showReturn.itemId, ...data }, userId, userName)) return false;
    setActiveModal(null);
    flash(single ? (toRepair ? "Item returned and moved to Under Repair." : "Item returned!") : `${qty} returned${toRepair ? `, ${toRepair} of them to repair` : ""}.`);
    return true;
  }

  // ── Change a loan's due date ──
  async function handleDue(data) {
    if (!await changeLoanDue(showDue._docId, data, userId)) return false;
    setActiveModal(null);
    flash("Due date saved.");
    return true;
  }

  // ── Mark Repair ──
  async function handleRepair() {
    if (!showRepair || !repairForm.issue.trim()) return;
    const qty = wholeUnits(repairForm.qty);
    if (!qty) { flashError("Enter how many to send to repair."); return; }
    setSaving(true);
    const ok = await markRepair(showRepair._docId, {
      itemId: showRepair.itemId,
      qty,
      issue: repairForm.issue.trim(),
      handler: repairForm.handler,
      expectedDate: repairForm.expectedDate
    }, userId, userName);
    if (!ok) { setSaving(false); return; } // the store already said why; keep the form
    setActiveModal(null);
    setSaving(false);
    flash(qty > 1 ? `${qty} sent to repair!` : "Item sent to repair!");
  }

  // ── Mark Repaired ──
  async function handleRepaired(item, qty) {
    setSaving(true);
    const ok = await markRepaired(item._docId, { itemId: item.itemId, qty }, userId, userName);
    setSaving(false);
    if (!ok) return false;
    setActiveModal(m => (m?.type === 'repaired' ? null : m));
    flash(qty > 1 ? `${qty} marked as repaired!` : "Item marked as repaired!");
    return true;
  }

  // ── Retire ──
  async function handleRetire() {
    if (!showRetire) return;
    if (retireForm.recoveryValue !== "" && Number(retireForm.recoveryValue) < 0) { flashError("Recovery value cannot be negative."); return; }
    const target = showRetire;
    const { quantity } = itemStock(target);
    const qty = retireQty;
    if (cannotRetire) { flashError(retireMax ? `Enter how many to retire, from 1 to ${retireMax}.` : "None of these can be retired right now."); return; }
    const part = qty < quantity;
    const fromRepair = part && retireSource === 'repair';
    setSaving(true);
    const prior = await retireItem(target._docId, {
      itemId: target.itemId,
      ...(part ? { qty, fromRepair } : { expected: quantity }),
      reason: retireForm.reason,
      date: retireForm.date || today,
      notes: retireForm.notes,
      recoveryValue: retireForm.recoveryValue ? Number(retireForm.recoveryValue) : null
    }, userId, userName);
    if (!prior) { setSaving(false); return; } // the store already said why; keep the form
    setActiveModal(null);
    setSaving(false);
    setUndo({
      message: part ? `${qty} of ${target.itemId} retired. ${itemStock(prior).quantity - qty} left.` : `${target.itemId} retired.`,
      onUndo: () => unretireItem(target._docId, part ? { qty, fromRepair, prior } : { prior }, userId),
    });
  }

  // ── Restore ──
  async function handleRestore(item) {
    setSaving(true);
    const ok = await unretireItem(item._docId, {}, userId);
    setSaving(false);
    if (ok) flash(`${item.itemId} is back in active items as Available.`);
  }

  // ── Delete ──
  async function handleDeleteItem(item) {
    const ok = await confirm({
      title: 'Delete item?',
      message: <>Permanently delete <strong>{item.description}</strong> ({item.itemId}). Activity history is preserved, but the item itself cannot be recovered.</>,
      confirmLabel: 'Delete',
      danger: true,
      typeToConfirm: item.itemId,
    });
    if (!ok) return;
    if (!await deleteItem(item._docId, item.itemId, userId, userName)) return;
    setActiveModal(null);
    flash("Item deleted.");
  }

  // ── Move to Supplies ──
  async function handleMoveToSupply() {
    if (!showMoveToSupply) return;
    const id = moveSupplyForm.supplyId.trim();
    if (id.length < 3) { flashError("Supply ID must be at least 3 characters."); return; }
    if (supplies.some(s => s.supplyId === id)) { flashError("A supply with that ID already exists."); return; }
    const quantity = parseCount(moveSupplyForm.quantity), minQuantity = parseCount(moveSupplyForm.minQuantity);
    if (quantity === undefined || minQuantity === undefined) { flashError("Quantities cannot be negative."); return; }
    setSaving(true);
    const ok = await moveItemToSupply(showMoveToSupply._docId, {
      supplyId: id,
      // An untouched count is read from the current record when it moves.
      quantity: quantity === itemStock(showMoveToSupply).quantity ? undefined : quantity,
      minQuantity,
      unit: moveSupplyForm.unit || "each",
    }, userId);
    setSaving(false);
    if (!ok) return;
    setShowMoveToSupply(null);
    flash("Moved to supplies.");
  }

  // Open edit with pre-filled data
  function openEdit(item) {
    setItemForm({
      itemId: item.itemId || "",
      description: item.description || "",
      location: item.location || "",
      spot: item.spot || "",
      roomDocId: item.roomDocId || "",
      roomName: item.roomName || "",
      ministry: item.ministry || "",
      condition: item.condition || "Good",
      notes: item.notes || "",
      tags: item.tags || [],
      quantity: String(itemStock(item).quantity),
      purchaseDate: item.purchaseDate || "",
      purchasePrice: item.purchasePrice ?? "",
      warrantyExpiry: item.warrantyExpiry || "",
      estimatedValue: item.estimatedValue ?? "",
    });
    setShowFinancial(!!(item.purchaseDate || item.purchasePrice != null || item.warrantyExpiry || item.estimatedValue != null));
    setPhotoFile(null);
    setPhotoPreview(item.photoUrl || null);
    setActiveModal({ type: 'edit', item });
  }

  // Duplicate item — opens Add modal pre-filled (ID cleared)
  function openDuplicate(item) {
    const desc = item.description || "";
    setIdTouched(false);
    setItemForm({
      itemId: generateId(desc, records),
      description: desc,
      location: item.location || "",
      spot: item.spot || "",
      roomDocId: item.roomDocId || "",
      roomName: item.roomName || "",
      ministry: item.ministry || "",
      condition: item.condition === "Damaged" ? "Good" : item.condition || "Good", // the copy is a different, available item
      notes: item.notes || "",
      tags: item.tags || [],
      quantity: String(itemStock(item).quantity),
      purchaseDate: "",
      purchasePrice: "",
      warrantyExpiry: "",
      estimatedValue: "",
    });
    setShowFinancial(!!(item.purchaseDate || item.purchasePrice != null || item.warrantyExpiry || item.estimatedValue != null));
    setPhotoFile(null);
    setPhotoPreview(null);
    setActiveModal({ type: 'add', item: null });
  }

  const [newTagInput, setNewTagInput] = useState("");

  // Tag toggle
  function toggleTag(tag) {
    setItemForm(prev => ({
      ...prev,
      tags: prev.tags.includes(tag) ? prev.tags.filter(t => t !== tag) : [...prev.tags, tag]
    }));
  }
  async function addNewItemTag() {
    const tag = newTagInput.trim();
    if (!tag || tagOptions.map(t => t.toLowerCase()).includes(tag.toLowerCase())) return;
    if (!await addListEntry('tags', tag)) return; // the store already said why
    setItemForm(prev => ({ ...prev, tags: [...prev.tags, tag] }));
    setNewTagInput("");
  }

  // Status-based action buttons
  function itemActions(item) {
    const acts = [];
    const { quantity, free, loans, repairQty } = itemStock(item);
    if (free > 0) {
      acts.push(<button key="co" onClick={(e)=>{e.stopPropagation();setCoForm({ person:userName, qty:"1", purpose:"", ministry:item.ministry||"", date:today, returnDate:"" });setActiveModal({ type:'checkout', item });}} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>Check Out</button>);
      // The repair note is shared by every unit in repair, so it opens filled in.
      acts.push(<button key="rep" onClick={(e)=>{e.stopPropagation();setRepairForm({ qty:"1", issue:(repairQty && item.repairIssue)||"", handler:(repairQty && item.repairHandler)||"", expectedDate:(repairQty && item.repairExpectedDate)||"" });setActiveModal({ type:'repair', item });}} style={{ ...btnS, padding:"6px 14px", fontSize:12 }}>Send to Repair</button>);
    }
    if (loans.length > 0) {
      acts.push(<button key="ret" onClick={(e)=>{e.stopPropagation();setActiveModal({ type:'return', item });}} style={{ ...btnP, padding:"6px 14px", fontSize:12, background:B.gold }}>Return</button>);
    }
    if (repairQty > 0) {
      acts.push(<button key="fixed" disabled={saving} onClick={(e)=>{e.stopPropagation();if (quantity === 1 || repairQty === 1) handleRepaired(item, 1); else setActiveModal({ type:'repaired', item });}} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>Mark Repaired</button>);
    }
    if (item.status === ITEM_STATUS.DISPOSED && canManageItem(userProfile)) {
      acts.push(<button key="restore" disabled={saving} onClick={(e)=>{e.stopPropagation();handleRestore(item);}} style={{ ...btnP, padding:"6px 14px", fontSize:12 }}>Restore</button>);
    }
    if (item.status !== ITEM_STATUS.DISPOSED && canManageItem(userProfile)) {
      acts.push(<button key="dup" onClick={(e)=>{e.stopPropagation();openDuplicate(item);}} style={{ ...btnS, padding:"6px 14px", fontSize:12 }}>Duplicate</button>);
      acts.push(<button key="edit" onClick={(e)=>{e.stopPropagation();openEdit(item);}} style={{ ...btnS, padding:"6px 14px", fontSize:12 }}>Edit</button>);
    }
    return acts;
  }

  // ── Item detail row ──
  // A plain function, not a component: declared in here, a component would be a new type
  // on every render, and its rows would be rebuilt and lose keyboard focus.
  function renderItemRow(item) {
    const isMob = _isMobile;
    const selected = selectedIds.has(item._docId);
    const overdue = (item.loans || item.status !== ITEM_STATUS.IN_USE) && overdueLoans(item, today).length > 0;
    const { loans, repairQty, quantity } = itemStock(item);
    const borrowers = loans.map(l => (quantity > 1 ? `${l.person} (${l.qty})` : l.person)).filter(Boolean);
    const edge = selected ? "1.5px solid "+B.teal : overdue ? "1px solid #FECACA" : "1px solid "+B.sand;
    return (
      <div
        key={item._docId}
        onClick={()=>{ if(bulkMode) toggleSelect(item._docId); else setActiveModal({ type:'detail', item }); }}
        style={{
          display:"flex", alignItems:"center", justifyContent:"space-between",
          padding:isMob?"12px 14px":"14px 18px", borderRadius:12, cursor:"pointer",
          background: selected ? B.tealPale : overdue ? B.redPale : B.white,
          borderTop: edge, borderRight: edge, borderBottom: edge,
          borderLeft: overdue ? "4px solid "+B.red : edge,
          transition:"all 0.15s", flexWrap:"wrap", gap:10
        }}
        onMouseEnter={e=>{ if(!overdue && !selectedIds.has(item._docId)) e.currentTarget.style.borderColor=B.teal; e.currentTarget.style.boxShadow="0 2px 8px rgba(42,125,110,0.08)"; }}
        onMouseLeave={e=>{ e.currentTarget.style.borderColor=selectedIds.has(item._docId)?B.teal:overdue?"#FECACA":B.sand; if(overdue) e.currentTarget.style.borderLeftColor=B.red; e.currentTarget.style.boxShadow="none"; }}
      >
        {bulkMode && (
          <input type="checkbox" aria-label={`Select ${item.description || 'item'}`} checked={selectedIds.has(item._docId)} onChange={()=>toggleSelect(item._docId)} onClick={e=>e.stopPropagation()} style={{ width:16, height:16, cursor:"pointer", flexShrink:0, accentColor:B.teal }} />
        )}
        <div style={{ display:"flex", alignItems:"center", gap:12, flex:1, minWidth:0 }}>
          <div style={{ width:38, height:38, borderRadius:10, background:B.tealPale, display:"flex", alignItems:"center", justifyContent:"center", fontSize:16, flexShrink:0 }} aria-hidden="true">📋</div>
          <div style={{ minWidth:0 }}>
            {/* The keyboard way in: its click bubbles to the row, which opens or selects. */}
            <button type="button" title={item.description || "Unnamed"} style={{ display:"block", maxWidth:"100%", padding:0, border:"none", background:"none", cursor:"pointer", textAlign:"left", fontFamily:"inherit", fontWeight:600, fontSize:14, color:B.navy, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{item.description || "Unnamed"}</button>
            <div style={{ fontSize:12, color:B.textLight, display:"flex", gap:8, flexWrap:"wrap", marginTop:2 }}>
              <span style={{ fontFamily:"monospace", letterSpacing:1 }}>{item.itemId}</span>
              {placeText(item) && <span><EmojiIcon emoji="📍" decorative /> {placeText(item)}</span>}
              {borrowers.length > 0 && <span><EmojiIcon emoji="👤" decorative /> {borrowers.slice(0, 3).join(", ")}{borrowers.length > 3 && ` +${borrowers.length - 3} more`}</span>}
              {quantity > 1 && repairQty > 0 && <span><EmojiIcon emoji="🔧" decorative /> {repairQty} in repair</span>}
              {overdue && <span style={{ color:B.red, fontWeight:700 }}>OVERDUE</span>}
              {item.status === ITEM_STATUS.DISPOSED && <span>Retired{item.disposedDate ? ` ${item.disposedDate}` : ""}{item.disposedReason ? ` · ${RETIRE_REASONS[item.disposedReason] || item.disposedReason}` : ""}</span>}
            </div>
          </div>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", flexShrink:0 }}>
          <Badge {...stockBadge(item)} />
          {/* On mobile, all actions are in the detail modal — tap the row to open */}
          {!isMob && itemActions(item)}
        </div>
      </div>
    );
  }

  // Status counts for filter bar
  const counts = {
    all: activeItems.length,
    [ITEM_STATUS.AVAILABLE]:    activeItems.filter(i=>hasStatus(i, ITEM_STATUS.AVAILABLE)).length,
    [ITEM_STATUS.CHECKED_OUT]:  activeItems.filter(i=>hasStatus(i, ITEM_STATUS.CHECKED_OUT)).length,
    [ITEM_STATUS.IN_USE]:       activeItems.filter(i=>hasStatus(i, ITEM_STATUS.IN_USE)).length,
    [ITEM_STATUS.UNDER_REPAIR]: activeItems.filter(i=>hasStatus(i, ITEM_STATUS.UNDER_REPAIR)).length,
  };

  const filterStyle = { ...inp, width:"auto", minWidth:0, flex:_isMobile ? "1 1 40%" : "0 1 180px" }; // two per row on a phone

  return (
    <div>
      {/* Header */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20, flexWrap:"wrap", gap:12 }}>
        <h2 style={{ fontFamily:f1, fontSize:22, fontWeight:700, color:B.navy, margin:0 }}>All Items</h2>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          {activeItems.length > 0 && !bulkMode && <button aria-label="Export inventory as CSV" onClick={()=>exportItemsCSV(activeItems)} style={{ ...btnS, fontSize:13, padding:"9px 18px" }}>⬇ Export CSV</button>}
          {activeItems.length > 0 && !bulkMode && <button onClick={()=>printInventory(activeItems, config?.churchName)} style={{ ...btnS, fontSize:13, padding:"9px 18px" }}>🖨 Print</button>}
          {activeItems.length > 0 && !bulkMode && !showDisposed && <button aria-label="Select items for bulk actions" onClick={()=>{setBulkMode(true);setSelectedIds(new Set());}} style={{ ...btnS, fontSize:13, padding:"9px 18px" }}>☑ Select</button>}
          {!bulkMode && (isAdmin || isManager) && <button onClick={()=>{setItemForm(emptyItem);setPhotoFile(null);setPhotoPreview(null);setIdTouched(false);setActiveModal({ type:'add', item:null });}} style={btnP}>+ Add Item</button>}
        </div>
      </div>

      <FlashToast msg={msg} onClose={clearFlash} />

      {/* Public Requests Panel — admin only */}
      {isAdmin && publicRequests?.length > 0 && (
        <div style={{ background:B.goldLight, border:"1px solid "+B.gold, borderRadius:14, padding:"16px 20px", marginBottom:16 }}>
          <div style={{ fontFamily:f1, fontSize:15, fontWeight:700, color:B.navy, marginBottom:12 }}>
            📥 Item Requests ({publicRequests.length})
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
            {publicRequests.map(req => (
              <div key={req._docId} style={{ background:B.white, borderRadius:10, padding:"12px 16px", border:"1px solid "+B.gold, display:"flex", alignItems:"flex-start", gap:12, flexWrap:"wrap" }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:600, fontSize:14, color:B.navy }}>{req.itemDescription}</div>
                  <div style={{ fontSize:12, color:B.textMid, marginTop:4 }}>
                    From: <strong>{req.name}</strong>
                    {req.email && <> · {req.email}</>}
                    {req.phone && <> · {formatPhone(req.phone)}</>}
                    {req.dateNeeded && <> · Needed by: {req.dateNeeded}</>}
                    {req.urgency && req.urgency !== 'Low' && (
                      <span style={{ marginLeft:6, padding:"1px 8px", borderRadius:20, background:req.urgency==='High'?B.redPale:B.goldLight, color:req.urgency==='High'?B.red:B.navy, fontWeight:600, fontSize:11 }}>{req.urgency}</span>
                    )}
                  </div>
                  {req.notes && <div style={{ fontSize:12, color:B.textLight, marginTop:4 }}>{req.notes}</div>}
                  {req.submittedAt && <div style={{ fontSize:11, color:B.textLight, marginTop:4 }}>{req.submittedAt.split("T")[0]}</div>}
                </div>
                <button onClick={async ()=>{
                  const ok = await confirm({
                    title: 'Dismiss request?',
                    message: <>Dismiss the request from <strong>{req.name}</strong>?</>,
                    confirmLabel: 'Dismiss',
                  });
                  if (!ok) return;
                  await dismissPublicRequest(req._docId);
                }} style={{ ...btnS, fontSize:12, padding:"5px 12px", flexShrink:0 }}>Dismiss</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div style={{ background:B.white, borderRadius:14, padding:"16px 20px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <div style={{ display:"flex", gap:10, flexWrap:"wrap", alignItems:"center" }}>
          <div style={{ flex:"1 1 220px", position:"relative" }}>
            <input
              ref={searchRef}
              aria-label="Search items"
              style={{...inp, paddingLeft:36}}
              placeholder="Search by name, ID, place, tag, or notes..."
              value={search} onChange={e=>setSearch(e.target.value)}
            />
            <span aria-hidden="true" style={{ position:"absolute", left:12, top:"50%", transform:"translateY(-50%)", fontSize:14, color:B.textLight }}>🔍</span>
          </div>
          {!showDisposed && <select aria-label="Filter by status" value={statusFilter} onChange={e=>setStatus(e.target.value)} style={filterStyle}>
            <option value="all">All Statuses ({counts.all})</option>
            {FILTER_STATUSES.map(st => <option key={st} value={st}>{st} ({counts[st]})</option>)}
          </select>}
          {locations.length > 0 && (
            <select aria-label="Filter by location" value={locationFilter} onChange={e=>setLocation(e.target.value)} style={filterStyle}>
              <option value="all">All Locations</option>
              {locations.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
          )}
          {activeRooms.length > 0 && (
            <select aria-label="Filter by space" value={spaceFilter} onChange={e=>setSpace(e.target.value)} style={filterStyle}>
              <option value="all">All Spaces</option>
              {activeRooms.map(r => <option key={r._docId} value={r._docId}>{r.name}</option>)}
            </select>
          )}
          {ministries.length > 0 && (
            <select aria-label="Filter by ministry" value={ministryFilter} onChange={e=>setMinistry(e.target.value)} style={filterStyle}>
              <option value="all">All Ministries</option>
              {ministries.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          )}
          {tagOptions.length > 0 && (
            <select aria-label="Filter by tag" value={tagFilter} onChange={e=>setTag(e.target.value)} style={filterStyle}>
              <option value="all">All Tags</option>
              {tagOptions.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          )}
        </div>
      </div>

      {/* Bulk action bar */}
      {bulkMode && (
        <div style={{ background:B.navy, borderRadius:12, padding:"12px 16px", marginBottom:16, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
          <label style={{ display:"flex", alignItems:"center", gap:6, cursor:"pointer" }}>
            <input
              type="checkbox"
              aria-label="Select all visible items"
              checked={displayItems.length > 0 && displayItems.every(i => selectedIds.has(i._docId))}
              onChange={e => {
                const on = e.target.checked;
                setSelectedIds(prev => { const n = new Set(prev); displayItems.forEach(i => on ? n.add(i._docId) : n.delete(i._docId)); return n; });
              }}
              style={{ width:15, height:15, accentColor:B.teal, cursor:"pointer" }}
            />
            <span style={{ color:"rgba(255,255,255,0.75)", fontFamily:f1, fontSize:12 }}>All</span>
          </label>
          <span style={{ color:"#fff", fontFamily:f1, fontWeight:600, fontSize:13, flex:1 }}>
            {selectedItems.length > 0 ? `${selectedItems.length} item${selectedItems.length !== 1 ? "s" : ""} selected${hiddenSelected ? ` (${hiddenSelected} not shown by your search or filters)` : ""}` : "Select items below"}
          </span>
          {selectedItems.length > 0 && <>
            <button onClick={startBulkCheckout} style={{ ...btnS, fontSize:12, padding:"6px 12px" }}>Check Out</button>
            <button onClick={startBulkReturn} style={{ ...btnS, fontSize:12, padding:"6px 12px" }}><EmojiIcon emoji="↩" decorative /> Return</button>
            {locations.length > 0 && (isAdmin || isManager) && <button onClick={()=>{setBulkData(d=>({...d,newLoc:'',newSpot:''}));setBulkModal('loc');}} style={{ ...btnS, fontSize:12, padding:"6px 12px" }}><EmojiIcon emoji="📍" decorative /> Location</button>}
            <button aria-label="Export selected items as CSV" onClick={handleBulkExport} style={{ ...btnS, fontSize:12, padding:"6px 12px" }}>⬇ Export</button>
          </>}
          <button onClick={exitBulkMode} style={{ background:"rgba(255,255,255,0.1)", border:"1px solid rgba(255,255,255,0.2)", borderRadius:8, color:"#fff", cursor:"pointer", fontSize:12, padding:"6px 12px", fontFamily:f1, fontWeight:600 }}>Cancel</button>
        </div>
      )}

      {/* Item List */}
      <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
        {displayItems.length === 0 ? (
          <div style={{ background:B.white, borderRadius:18, padding:"48px 32px", border:"1px solid "+B.sand, textAlign:"center" }}>
            <div aria-hidden="true" style={{ fontSize:48, marginBottom:16 }}>📋</div>
            <h3 style={{ fontFamily:f1, color:B.navy, margin:"0 0 8px", fontSize:18 }}>
              {shownItems.length === 0 ? (showDisposed ? "No retired items" : "No items yet") : search ? "No items match your search" : "No items match your filters"}
            </h3>
            <p style={{ color:B.textLight, fontSize:14 }}>
              {shownItems.length === 0 ? (showDisposed ? "Items you retire are kept here." : (isAdmin || isManager) ? "Add your first inventory item to get started." : "No items yet. Ask an admin or manager to add inventory.") : search ? "Try a different search term or clear the search." : "Try adjusting your filters."}
            </p>
          </div>
        ) : displayItems.map(renderItemRow)}
      </div>

      {/* Disposed toggle */}
      {(disposedItems.length > 0 || showDisposed) && (
        <div style={{ marginTop:20, textAlign:"center" }}>
          <button onClick={()=>{ exitBulkMode(); setShowDisposed(!showDisposed); }} style={{ ...btnS, fontSize:13, color:B.textLight }}>
            {showDisposed ? "← Back to active items" : `Show retired items (${disposedItems.length})`}
          </button>
        </div>
      )}

      {/* Detail Expand */}
      {showDetail && (
        <Modal open={true} onClose={()=>setActiveModal(null)} title={showDetail.description || "Item Details"}>
          {/* Photo */}
          {showDetail.photoUrl && (
            <div style={{ marginBottom:16, textAlign:"center" }}>
              <img src={showDetail.photoUrl} alt={showDetail.description} style={{ maxWidth:"100%", maxHeight:220, borderRadius:10, border:"1px solid "+B.sand, objectFit:"contain" }} />
            </div>
          )}
          {!liveDetail && <p role="alert" style={{ background:B.redPale, borderRadius:10, padding:"10px 14px", margin:"0 0 14px", fontSize:13, color:B.red, fontWeight:600 }}>This item is no longer in your inventory. It was deleted or moved to Supplies.</p>}
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
            <DetailField label="Item ID"><span style={{ fontFamily:"monospace" }}>{showDetail.itemId}</span></DetailField>
            <DetailField label="Status"><Badge {...stockBadge(showDetail)}/></DetailField>
            {detailStock.quantity > 1 && <DetailField label="Quantity"><strong>{detailStock.quantity}</strong>{showDetail.status !== ITEM_STATUS.DISPOSED && ` · ${stockBreakdown(showDetail)}`}</DetailField>}
            <DetailField label="Location">{showDetail.location || "—"}</DetailField>
            {showDetail.spot && <DetailField label="Spot">{showDetail.spot}</DetailField>}
            {showDetail.roomName && <DetailField label="Space">🏛️ {showDetail.roomName}</DetailField>}
            <DetailField label="Ministry">{showDetail.ministry || "—"}</DetailField>
            <DetailField label="Condition">{showDetail.condition || "—"}</DetailField>
            {detailStock.quantity === 1 && showDetail.status !== ITEM_STATUS.DISPOSED && <DetailField label="Assigned To">{detailLoan?.person || "—"}</DetailField>}
            {detailStock.quantity === 1 && detailLoan && <>
              {detailLoan.date && <DetailField label="Checked Out">{detailLoan.date}</DetailField>}
              <DetailField label="Expected Return">{detailLoan.returnDate || "No due date"} {liveDetail && <button type="button" onClick={()=>setActiveModal({ type:'due', item:showDetail, loanId:detailLoan.id })} style={{ background:"none", border:"none", padding:"2px 4px", color:B.teal, fontSize:13, fontWeight:600, fontFamily:f1, cursor:"pointer", textDecoration:"underline" }}>Change</button>}</DetailField>
              {detailLoan.purpose && <DetailField label="Purpose" wide>{detailLoan.purpose}</DetailField>}
            </>}
            {showDetail.repairIssue && <DetailField label="Repair Issue" wide>{showDetail.repairIssue}</DetailField>}
            {showDetail.repairHandler && <DetailField label="Repair Vendor">{showDetail.repairHandler}</DetailField>}
            {showDetail.repairExpectedDate && <DetailField label="Repair Expected">{showDetail.repairExpectedDate}</DetailField>}
            {showDetail.status === ITEM_STATUS.DISPOSED && <>
              <DetailField label="Retired On">{showDetail.disposedDate || "—"}</DetailField>
              <DetailField label="Reason">{RETIRE_REASONS[showDetail.disposedReason] || showDetail.disposedReason || "—"}</DetailField>
              {showDetail.recoveryValue != null && <DetailField label="Recovery Value">${Number(showDetail.recoveryValue).toLocaleString()}</DetailField>}
              {showDetail.disposedNotes && <DetailField label="Retirement Notes" wide>{showDetail.disposedNotes}</DetailField>}
            </>}
          </div>
          {detailStock.quantity > 1 && detailStock.loans.length > 0 && (
            <div style={{ marginTop:14 }}>
              <div style={{ ...fieldLabel, marginBottom:6 }}>Who has them</div>
              <LoanList item={showDetail} today={today} onReturn={loan=>setActiveModal({ type:'return', item:showDetail, loanId:loan.id })} onChangeDue={loan=>setActiveModal({ type:'due', item:showDetail, loanId:loan.id })} />
            </div>
          )}
          {showDetail.tags?.length > 0 && (
            <div style={{ marginTop:14 }}>
              <span style={{ fontSize:11, color:B.textLight, fontWeight:600, textTransform:"uppercase", fontFamily:f1 }}>Tags</span>
              <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:4 }}>
                {showDetail.tags.map(t => <span key={t} style={{ padding:"3px 10px", borderRadius:20, background:B.warmGray, fontSize:12, color:B.textMid, fontFamily:f1, fontWeight:500 }}>{t}</span>)}
              </div>
            </div>
          )}
          {showDetail.notes && <div style={{ marginTop:14 }}><span style={{ fontSize:11, color:B.textLight, fontWeight:600, textTransform:"uppercase", fontFamily:f1 }}>Notes</span><div style={{ fontSize:14, marginTop:2, color:B.textMid }}>{showDetail.notes}</div></div>}

          {/* Financial fields */}
          {(showDetail.purchaseDate || showDetail.purchasePrice != null || showDetail.warrantyExpiry || showDetail.estimatedValue != null) && (
            <div style={{ marginTop:14, paddingTop:14, borderTop:"1px solid "+B.sand }}>
              <span style={{ fontSize:11, color:B.textLight, fontWeight:600, textTransform:"uppercase", fontFamily:f1, display:"block", marginBottom:8 }}>Financial &amp; Warranty{detailStock.quantity > 1 && ` (all ${detailStock.quantity} together)`}</span>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, fontSize:13 }}>
                {showDetail.purchaseDate && <div><span style={{ color:B.textLight }}>Purchased:</span> {showDetail.purchaseDate}</div>}
                {showDetail.purchasePrice != null && <div><span style={{ color:B.textLight }}>Orig. Cost:</span> ${Number(showDetail.purchasePrice).toLocaleString()}</div>}
                {showDetail.estimatedValue != null && <div><span style={{ color:B.textLight }}>Current Value:</span> ${Number(showDetail.estimatedValue).toLocaleString()}</div>}
                {showDetail.warrantyExpiry && (
                  <div style={{ color: showDetail.warrantyExpiry < today ? B.red : B.teal, fontWeight:600 }}>
                    Warranty {showDetail.warrantyExpiry < today ? "EXPIRED" : "expires"}: {showDetail.warrantyExpiry}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* QR Code */}
          {(() => {
            const itemUrl = window.location.origin + window.location.pathname.replace(/\/+$/, '') + '?item=' + encodeURIComponent(showDetail.itemId);
            return (
              <div style={{ marginTop:18, paddingTop:16, borderTop:"1px solid "+B.sand }}>
                <div style={{ fontSize:11, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:10 }}>QR Code — Scan to open this item</div>
                <div style={{ display:"flex", alignItems:"flex-start", gap:16, flexWrap:"wrap" }}>
                  {detailQrUrl && <img src={detailQrUrl} alt={`QR for ${showDetail.itemId}`} style={{ width:110, height:110, borderRadius:8, border:"1px solid "+B.sand, flexShrink:0 }} />}
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:12, color:B.textMid, marginBottom:8, wordBreak:"break-all", lineHeight:1.5 }}>{itemUrl}</div>
                    {detailQrUrl && (
                      <a
                        href={detailQrUrl}
                        download={`qr-${showDetail.itemId}.png`}
                        style={{ ...btnS, fontSize:11, padding:"5px 12px", textDecoration:"none", display:"inline-block", color:B.textDark }}>
                        ↓ Download QR
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Item History */}
          {(() => {
            if (!history.rows.length && !history.failed && !history.loading) return null;
            const icons = { check_out:"📤", return:"↩️", change_due:"📅", add_item:"➕", dispose:"🗑️", mark_repair:"🔧", mark_repaired:"✅", edit_item:"✏️", restore_item:"↩️" };
            const labels = { check_out:"Checked Out", return:"Returned", change_due:"Due Date Changed", add_item:"Added", dispose:"Retired", mark_repair:"Sent to Repair", mark_repaired:"Repair Complete", edit_item:"Edited", restore_item:"Restored" };
            return (
              <div style={{ marginTop:18, paddingTop:16, borderTop:"1px solid "+B.sand }}>
                <div style={{ fontSize:11, color:B.textLight, fontWeight:600, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:8 }}>History ({history.rows.length})</div>
                {history.loading && <p style={{ fontSize:12, color:B.textLight, margin:"0 0 8px" }}>Loading history…</p>}
                {history.failed && <p style={{ fontSize:12, color:B.textLight, margin:"0 0 8px" }}>Older history could not be loaded.</p>}
                <div style={{ maxHeight:200, overflowY:"auto", borderRadius:8, border:history.rows.length ? "1px solid "+B.sand : "none" }}>
                  {history.rows.map((l, i) => (
                    <div key={l._docId} style={{ display:"flex", alignItems:"center", gap:10, padding:"8px 12px", borderBottom:i<history.rows.length-1?"1px solid "+B.sand:"none", background:i%2===0?B.white:B.warmGray }}>
                      <EmojiIcon emoji={icons[l.action]||"📋"} decorative style={{ fontSize:14, flexShrink:0 }} />
                      <div style={{ flex:1, minWidth:0 }}>
                        <span style={{ fontSize:12, fontWeight:600, color:B.textDark }}>{labels[l.action]||l.action.replace(/_/g," ")}</span>
                        {l.details?.qty > 1 && <span style={{ fontSize:12, color:B.textMid }}> × {l.details.qty}</span>}
                        {(l.details?.person || l.details?.returnedBy) && <span style={{ fontSize:12, color:B.textMid }}> · {l.details.person || l.details.returnedBy}</span>}
                        {l.details?.damaged > 0 && l.details.qty > 1 && <span style={{ fontSize:12, color:B.textMid }}> · {l.details.damaged} damaged</span>}
                        {l.action === 'change_due' && <span style={{ fontSize:12, color:B.textMid }}> · now {l.details?.expectedReturn}</span>}
                        {l.details?.quantityLeft != null && <span style={{ fontSize:12, color:B.textMid }}> · {l.details.quantityLeft} left</span>}
                        {l.details?.previousQuantity != null && <span style={{ fontSize:12, color:B.textMid }}> · quantity {l.details.previousQuantity} → {l.details.quantity}</span>}
                        {l.details?.purpose && <span style={{ fontSize:12, color:B.textMid }}> · {l.details.purpose}</span>}
                        {l.details?.condition && <span style={{ fontSize:12, color:B.textMid }}> · {l.details.condition}</span>}
                        {l.action === 'edit_item' && placeText(l.details || {}) && <span style={{ fontSize:12, color:B.textMid }}> · moved to {placeText(l.details)}</span>}
                        {l.details?.previousItemId && <span style={{ fontSize:12, color:B.textMid }}> · was {l.details.previousItemId}</span>}
                        <span style={{ fontSize:11, color:B.textLight }}> · {l.performedByName}</span>
                      </div>
                      <span style={{ fontSize:11, color:B.textLight, flexShrink:0 }}>{l.timestamp?.split("T")[0]}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {canManageItem(userProfile) && liveDetail && showDetail.status !== ITEM_STATUS.DISPOSED && (
            <div style={{ marginTop:18 }}>
              <button type="button" onClick={()=>{ setMoveSupplyForm({ supplyId:"", quantity:String(detailStock.quantity), minQuantity:"5", unit:"each" }); setShowMoveToSupply(showDetail); setActiveModal(null); }} style={{ background:"none", border:"none", color:B.textLight, fontSize:12, cursor:"pointer", fontFamily:f1 }}>
                Move to Supplies →
              </button>
            </div>
          )}
          {liveDetail && <Modal.Footer>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
              {itemActions(showDetail)}
              <button onClick={()=>printLabel(showDetail, config?.churchName)} style={{ ...btnS, padding:"6px 14px", fontSize:12 }}>🖨 Print Label</button>
              {canManageItem(userProfile) && showDetail.status !== ITEM_STATUS.DISPOSED && (
                <button onClick={()=>{const { free, repairQty } = itemStock(showDetail);setRetireForm({ qty:"", source:!repairQty ? "" : free ? "free" : "repair", reason:"Broken", date:today, notes:"", recoveryValue:"" });setActiveModal({ type:'retire', item:showDetail });}} style={{ ...btnD, padding:"6px 14px", fontSize:12 }}>Retire</button>
              )}
              {isAdmin && (
                <button onClick={()=>handleDeleteItem(showDetail)} style={{ ...btnD, padding:"6px 14px", fontSize:12, background:"#7f1d1d", borderColor:"#7f1d1d", color:B.white }}>Delete</button>
              )}
            </div>
          </Modal.Footer>}
        </Modal>
      )}

      {/* ═══ MOVE TO SUPPLIES MODAL ═══ */}
      {showMoveToSupply && (
        <Modal open={!!showMoveToSupply} onClose={()=>setShowMoveToSupply(null)} title={`Move to Supplies: ${showMoveToSupply?.description||""}`}>
          <p style={{ fontSize:13, color:B.textMid, marginBottom:16 }}>
            Description, count, location, spot, ministry, tags, and notes will carry over. The inventory record will be permanently deleted.
          </p>
          <FF label="Supply ID" required>
            <input style={inp} value={moveSupplyForm.supplyId} onChange={e=>setMoveSupplyForm({...moveSupplyForm, supplyId:e.target.value})} placeholder="e.g. BATT-AA (min 3 chars)" autoFocus/>
          </FF>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:12 }}>
            <FF label="Starting Qty"><input style={inp} type="number" min="0" placeholder="Not counted" value={moveSupplyForm.quantity} onChange={e=>setMoveSupplyForm({...moveSupplyForm, quantity:e.target.value})}/></FF>
            <FF label="Min Qty (alert)"><input style={inp} type="number" min="0" placeholder="No alert" value={moveSupplyForm.minQuantity} onChange={e=>setMoveSupplyForm({...moveSupplyForm, minQuantity:e.target.value})}/></FF>
            <FF label="Unit"><select style={inp} value={moveSupplyForm.unit} onChange={e=>setMoveSupplyForm({...moveSupplyForm, unit:e.target.value})}>
              <option value="each">Each</option><option value="pack">Pack</option><option value="box">Box</option><option value="roll">Roll</option><option value="ream">Ream</option><option value="case">Case</option><option value="gallon">Gallon</option><option value="bottle">Bottle</option>
            </select></FF>
          </div>
          <button onClick={handleMoveToSupply} disabled={saving||moveSupplyForm.supplyId.trim().length < 3} style={{ ...btnP, width:"100%", opacity:(saving||moveSupplyForm.supplyId.trim().length < 3)?.5:1, marginTop:4 }}>
            {saving ? "Moving…" : "Move to Supplies"}
          </button>
        </Modal>
      )}

      {/* ═══ ADD ITEM MODAL ═══ */}
      <Modal open={showAdd} onClose={()=>setActiveModal(null)} title="Add New Item">
        <FF label="Description"><input style={inp} value={itemForm.description} onChange={e=>{const d=e.target.value;setItemForm(f=>{const u={...f,description:d};if(!idTouched)u.itemId=generateId(d,records);return u;});}} placeholder="e.g. Wireless Microphone A" autoFocus/></FF>
        <FF label="Item ID"><input style={{...inp, fontFamily:"monospace", letterSpacing:1}} value={itemForm.itemId} onChange={e=>{setIdTouched(true);setItemForm({...itemForm,itemId:e.target.value.toUpperCase()});}} placeholder="Auto-filled from description"/></FF>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Location"><select style={inp} value={itemForm.location} onChange={e=>setItemForm({...itemForm, location:e.target.value, spot:itemForm.location?"":itemForm.spot})}>
            <option value="">— Select —</option>
            {locations.map(l => <option key={l} value={l}>{l}</option>)}
          </select></FF>
          <FF label="Ministry"><select style={inp} value={itemForm.ministry} onChange={e=>setItemForm({...itemForm, ministry:e.target.value})}>
            <option value="">— Select —</option>
            {ministries.map(m => <option key={m} value={m}>{m}</option>)}
          </select></FF>
        </div>
        <SpotField value={itemForm.spot} onChange={spot=>setItemForm(f=>({...f, spot}))} location={itemForm.location} records={records} />
        {activeRooms.length > 0 && (
          <FF label="Space (optional)">
            <select style={inp} value={itemForm.roomDocId} onChange={e=>handleSelectSpace(e.target.value)}>
              <option value="">— Not in a reservable space —</option>
              {activeRooms.map(r => <option key={r._docId} value={r._docId}>{r.name}</option>)}
            </select>
            <div style={{ fontSize:12, color:B.textLight, marginTop:4 }}>Link to a room to track what's in each space and suggest it when booking that room.</div>
          </FF>
        )}
        <QtyField label="Quantity" value={itemForm.quantity} onChange={quantity=>setItemForm(f=>({...f, quantity}))} hint="How many of these you keep as one record." />
        <FF label="Condition"><select style={inp} value={itemForm.condition} onChange={e=>setItemForm({...itemForm, condition:e.target.value})}>
          <option value="New">New</option><option value="Good">Good</option><option value="Fair">Fair</option><option value="Poor">Poor</option>
        </select></FF>
        <FF label="Tags">
          <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom: tagOptions.length > 0 ? 8 : 0 }}>
            {tagOptions.map(t => (
              <button key={t} type="button" onClick={()=>toggleTag(t)}
                style={{ padding:"5px 12px", borderRadius:20, fontSize:12, fontFamily:f1, fontWeight:500, cursor:"pointer",
                  border: itemForm.tags.includes(t) ? "1px solid "+B.teal : "1px solid "+B.sand,
                  background: itemForm.tags.includes(t) ? B.tealPale : B.white,
                  color: itemForm.tags.includes(t) ? B.teal : B.textMid
                }}>{t}</button>
            ))}
          </div>
          <div style={{ display:"flex", gap:6 }}>
            <input style={{ ...inp, flex:1, fontSize:12, padding:"5px 10px" }} placeholder="New tag…" value={newTagInput} onChange={e=>setNewTagInput(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter"){e.preventDefault();addNewItemTag();}}} />
            <button type="button" onClick={addNewItemTag} style={{ ...btnS, padding:"5px 12px", fontSize:12, whiteSpace:"nowrap" }}>+ Add</button>
          </div>
        </FF>
        <FF label="Notes"><textarea style={{...inp, minHeight:60, resize:"vertical"}} value={itemForm.notes} onChange={e=>setItemForm({...itemForm, notes:e.target.value})} placeholder="Optional notes..."/></FF>
        <div style={{ marginBottom:12 }}>
          <button type="button" onClick={()=>setShowFinancial(v=>!v)} style={{ background:"none", border:"none", cursor:"pointer", color:B.teal, fontWeight:600, fontSize:13, fontFamily:f1, padding:0, display:"flex", alignItems:"center", gap:4 }}>
            <span>{showFinancial ? "▾" : "▸"}</span> Financial &amp; Warranty (optional)
          </button>
          {showFinancial && (
            <div style={{ marginTop:10, padding:"14px 16px", background:B.warmGray, borderRadius:10 }}>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
                <FF label="Purchase Date"><input style={inp} type="date" value={itemForm.purchaseDate} onChange={e=>setItemForm({...itemForm, purchaseDate:e.target.value})}/></FF>
                <FF label="Purchase Price ($)"><input style={inp} type="number" min="0" step="0.01" value={itemForm.purchasePrice} onChange={e=>setItemForm({...itemForm, purchasePrice:e.target.value})} placeholder="0.00"/></FF>
                <FF label="Warranty Expiry"><input style={inp} type="date" value={itemForm.warrantyExpiry} onChange={e=>setItemForm({...itemForm, warrantyExpiry:e.target.value})}/></FF>
                <FF label="Current Value Override ($)"><input style={inp} type="number" min="0" step="0.01" value={itemForm.estimatedValue} onChange={e=>setItemForm({...itemForm, estimatedValue:e.target.value})} placeholder="Auto-calculated"/></FF>
              </div>
              {wholeUnits(itemForm.quantity) > 1 && <p style={{ margin:"8px 0 0", fontSize:12, color:B.textMid, fontWeight:600 }}>Enter the price and value for all {wholeUnits(itemForm.quantity)} together, not for one.</p>}
              <p style={{ margin:"8px 0 0", fontSize:11, color:B.textLight }}>Current value is auto-estimated from purchase price (straight-line, 5-yr). Enter an override to use a specific value.</p>
            </div>
          )}
        </div>
        <FF label="Photo (optional)">
          {photoPreview && (
            <div style={{ marginBottom:8, position:"relative", display:"inline-block" }}>
              <img src={photoPreview} alt="Preview" style={{ width:120, height:80, objectFit:"cover", borderRadius:8, border:"1px solid "+B.sand, display:"block" }} />
              <button type="button" aria-label="Remove photo" onClick={()=>{setPhotoFile(null);setPhotoPreview(null);}} style={{ position:"absolute", top:-10, right:-10, width:28, height:28, borderRadius:"50%", background:B.red, color:"#fff", border:"none", cursor:"pointer", fontSize:13, fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center" }}>×</button>
            </div>
          )}
          <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
            <PhotoPicker id="photo-add" label={photoPreview?"📷 Change Photo":"📷 Add Photo"} onFile={f=>{setPhotoFile(f);setPhotoPreview(URL.createObjectURL(f));setIdentifying(false);}} />
            {photoFile && (
              <button type="button" onClick={handleIdentify} disabled={identifying} style={{ ...btnS, fontSize:13, padding:"7px 16px", opacity:identifying?.6:1 }}>
                {identifying ? "Identifying…" : "✨ Identify Item"}
              </button>
            )}
          </div>
        </FF>
        <button onClick={handleAdd} disabled={saving||itemForm.itemId.trim().length<3||!itemForm.description.trim()} style={{ ...btnP, width:"100%", opacity:(saving||itemForm.itemId.trim().length<3||!itemForm.description.trim())?.5:1, marginTop:4 }}>
          {saving ? "Saving..." : "Add Item"}
        </button>
      </Modal>

      {/* ═══ EDIT ITEM MODAL ═══ */}
      <Modal open={!!showEdit} onClose={()=>setActiveModal(null)} title="Edit Item">
        <FF label="Item ID"><input style={{...inp, fontFamily:"monospace", letterSpacing:1}} value={itemForm.itemId} onChange={e=>setItemForm({...itemForm, itemId:e.target.value.toUpperCase()})} placeholder="e.g. MIC-001"/></FF>
        <FF label="Description"><input style={inp} value={itemForm.description} onChange={e=>setItemForm({...itemForm, description:e.target.value})} placeholder="Description"/></FF>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Location"><select style={inp} value={itemForm.location} onChange={e=>setItemForm({...itemForm, location:e.target.value, spot:itemForm.location?"":itemForm.spot})}>
            <option value="">— Select —</option>
            {locations.map(l => <option key={l} value={l}>{l}</option>)}
          </select></FF>
          <FF label="Ministry"><select style={inp} value={itemForm.ministry} onChange={e=>setItemForm({...itemForm, ministry:e.target.value})}>
            <option value="">— Select —</option>
            {ministries.map(m => <option key={m} value={m}>{m}</option>)}
          </select></FF>
        </div>
        <SpotField value={itemForm.spot} onChange={spot=>setItemForm(f=>({...f, spot}))} location={itemForm.location} records={records} />
        {activeRooms.length > 0 && (
          <FF label="Space (optional)">
            <select style={inp} value={itemForm.roomDocId} onChange={e=>handleSelectSpace(e.target.value)}>
              <option value="">— Not in a reservable space —</option>
              {activeRooms.map(r => <option key={r._docId} value={r._docId}>{r.name}</option>)}
            </select>
            <div style={{ fontSize:12, color:B.textLight, marginTop:4 }}>Link to a room to track what's in each space and suggest it when booking that room.</div>
          </FF>
        )}
        <QtyField label="Quantity" value={itemForm.quantity} onChange={quantity=>setItemForm(f=>({...f, quantity}))} hint="How many of these you keep as one record." />
        <FF label="Condition"><select style={inp} value={itemForm.condition} onChange={e=>setItemForm({...itemForm, condition:e.target.value})}>
          <option value="New">New</option><option value="Good">Good</option><option value="Fair">Fair</option><option value="Poor">Poor</option><option value="Damaged">Damaged</option>
        </select></FF>
        <FF label="Tags">
          <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom: tagOptions.length > 0 ? 8 : 0 }}>
            {tagOptions.map(t => (
              <button key={t} type="button" onClick={()=>toggleTag(t)}
                style={{ padding:"5px 12px", borderRadius:20, fontSize:12, fontFamily:f1, fontWeight:500, cursor:"pointer",
                  border: itemForm.tags.includes(t) ? "1px solid "+B.teal : "1px solid "+B.sand,
                  background: itemForm.tags.includes(t) ? B.tealPale : B.white,
                  color: itemForm.tags.includes(t) ? B.teal : B.textMid
                }}>{t}</button>
            ))}
          </div>
          <div style={{ display:"flex", gap:6 }}>
            <input style={{ ...inp, flex:1, fontSize:12, padding:"5px 10px" }} placeholder="New tag…" value={newTagInput} onChange={e=>setNewTagInput(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter"){e.preventDefault();addNewItemTag();}}} />
            <button type="button" onClick={addNewItemTag} style={{ ...btnS, padding:"5px 12px", fontSize:12, whiteSpace:"nowrap" }}>+ Add</button>
          </div>
        </FF>
        <FF label="Notes"><textarea style={{...inp, minHeight:60, resize:"vertical"}} value={itemForm.notes} onChange={e=>setItemForm({...itemForm, notes:e.target.value})} placeholder="Optional notes..."/></FF>
        <div style={{ marginBottom:12 }}>
          <button type="button" onClick={()=>setShowFinancial(v=>!v)} style={{ background:"none", border:"none", cursor:"pointer", color:B.teal, fontWeight:600, fontSize:13, fontFamily:f1, padding:0, display:"flex", alignItems:"center", gap:4 }}>
            <span>{showFinancial ? "▾" : "▸"}</span> Financial &amp; Warranty (optional)
          </button>
          {showFinancial && (
            <div style={{ marginTop:10, padding:"14px 16px", background:B.warmGray, borderRadius:10 }}>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
                <FF label="Purchase Date"><input style={inp} type="date" value={itemForm.purchaseDate} onChange={e=>setItemForm({...itemForm, purchaseDate:e.target.value})}/></FF>
                <FF label="Purchase Price ($)"><input style={inp} type="number" min="0" step="0.01" value={itemForm.purchasePrice} onChange={e=>setItemForm({...itemForm, purchasePrice:e.target.value})} placeholder="0.00"/></FF>
                <FF label="Warranty Expiry"><input style={inp} type="date" value={itemForm.warrantyExpiry} onChange={e=>setItemForm({...itemForm, warrantyExpiry:e.target.value})}/></FF>
                <FF label="Current Value Override ($)"><input style={inp} type="number" min="0" step="0.01" value={itemForm.estimatedValue} onChange={e=>setItemForm({...itemForm, estimatedValue:e.target.value})} placeholder="Auto-calculated"/></FF>
              </div>
              {wholeUnits(itemForm.quantity) > 1 && <p style={{ margin:"8px 0 0", fontSize:12, color:B.textMid, fontWeight:600 }}>Enter the price and value for all {wholeUnits(itemForm.quantity)} together, not for one.</p>}
              <p style={{ margin:"8px 0 0", fontSize:11, color:B.textLight }}>Current value is auto-estimated from purchase price (straight-line, 5-yr). Enter an override to use a specific value.</p>
            </div>
          )}
        </div>
        <FF label="Photo (optional)">
          {photoPreview && (
            <div style={{ marginBottom:8, position:"relative", display:"inline-block" }}>
              <img src={photoPreview} alt="Preview" style={{ width:120, height:80, objectFit:"cover", borderRadius:8, border:"1px solid "+B.sand, display:"block" }} />
              <button type="button" aria-label="Remove photo" onClick={()=>{setPhotoFile(null);setPhotoPreview(null);}} style={{ position:"absolute", top:-10, right:-10, width:28, height:28, borderRadius:"50%", background:B.red, color:"#fff", border:"none", cursor:"pointer", fontSize:13, fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center" }}>×</button>
            </div>
          )}
          <div><PhotoPicker id="photo-edit" label={photoPreview?"📷 Change Photo":"📷 Add Photo"} onFile={f=>{setPhotoFile(f);setPhotoPreview(URL.createObjectURL(f));}} /></div>
        </FF>
        <button onClick={handleEdit} disabled={saving||!itemForm.description.trim()} style={{ ...btnP, width:"100%", opacity:(saving||!itemForm.description.trim())?.5:1, marginTop:4 }}>
          {saving ? "Saving..." : "Save Changes"}
        </button>
      </Modal>

      {/* ═══ CHECK OUT MODAL ═══ */}
      <Modal open={!!showCheckOut} onClose={()=>setActiveModal(null)} title={`Check Out: ${showCheckOut?.description||""}`}>
        <FF label="Who's taking it?"><input style={inp} value={coForm.person} onChange={e=>setCoForm({...coForm, person:e.target.value})} placeholder="Person's name"/></FF>
        {showCheckOut && itemStock(showCheckOut).quantity > 1 && <QtyField value={coForm.qty} onChange={qty=>setCoForm(f=>({...f, qty}))} max={itemStock(showCheckOut).free} hint={`${itemStock(showCheckOut).free} of ${itemStock(showCheckOut).quantity} are free.`} />}
        <FF label="Purpose"><input style={inp} value={coForm.purpose} onChange={e=>setCoForm({...coForm, purpose:e.target.value})} placeholder="e.g. Sunday worship, youth retreat"/></FF>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Ministry"><select style={inp} value={coForm.ministry} onChange={e=>setCoForm({...coForm, ministry:e.target.value})}>
            <option value="">— Select —</option>
            {ministries.map(m => <option key={m} value={m}>{m}</option>)}
          </select></FF>
          <FF label="Check-out Date"><input style={inp} type="date" value={coForm.date} onChange={e=>setCoForm({...coForm, date:e.target.value})}/></FF>
        </div>
        <FF label="Expected Return"><input style={inp} type="date" value={coForm.returnDate} onChange={e=>setCoForm({...coForm, returnDate:e.target.value})}/></FF>
        <button onClick={handleCheckOut} disabled={saving||!coForm.person.trim()} style={{ ...btnP, width:"100%", opacity:(saving||!coForm.person.trim())?.5:1, marginTop:4 }}>
          {saving ? "Processing..." : showCheckOut && itemStock(showCheckOut).quantity > 1 ? `Check Out ${wholeUnits(coForm.qty) || ""}` : "Check Out Item"}
        </button>
      </Modal>

      {/* ═══ RETURN, DUE DATE, REPAIRED ═══ */}
      {showReturn && <ReturnDialog item={showReturn} loanId={activeModal.loanId} today={today} onClose={()=>setActiveModal(null)} onSave={handleReturn} />}
      {showDue && <DueDateDialog item={showDue} loanId={activeModal.loanId} onClose={()=>setActiveModal(null)} onSave={handleDue} />}
      {showRepaired && <RepairedDialog item={showRepaired} onClose={()=>setActiveModal(null)} onSave={qty=>handleRepaired(showRepaired, qty)} />}

      {/* ═══ REPAIR MODAL ═══ */}
      <Modal open={!!showRepair} onClose={()=>setActiveModal(null)} title={`Send to Repair: ${showRepair?.description||""}`}>
        {showRepair && itemStock(showRepair).quantity > 1 && <QtyField value={repairForm.qty} onChange={qty=>setRepairForm(f=>({...f, qty}))} max={itemStock(showRepair).free} hint={`${stockBreakdown(showRepair)}.${itemStock(showRepair).repairQty ? " The details below cover everything in repair." : ""}`} />}
        <FF label="What's the issue?"><textarea style={{...inp, minHeight:60, resize:"vertical"}} value={repairForm.issue} onChange={e=>setRepairForm({...repairForm, issue:e.target.value})} placeholder="Describe the problem..."/></FF>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Handler / Vendor"><input style={inp} value={repairForm.handler} onChange={e=>setRepairForm({...repairForm, handler:e.target.value})} placeholder="Who's fixing it?"/></FF>
          <FF label="Expected Repair Date"><input style={inp} type="date" value={repairForm.expectedDate} onChange={e=>setRepairForm({...repairForm, expectedDate:e.target.value})}/></FF>
        </div>
        <button onClick={handleRepair} disabled={saving||!repairForm.issue.trim()} style={{ ...btnP, width:"100%", opacity:(saving||!repairForm.issue.trim())?.5:1, marginTop:4 }}>
          {saving ? "Processing..." : "Send to Repair"}
        </button>
      </Modal>

      {/* ═══ RETIRE MODAL ═══ */}
      <Modal open={!!showRetire} onClose={()=>setActiveModal(null)} title={`Retire: ${showRetire?.description||""}`}>
        <div style={{ background:B.redPale, borderRadius:10, padding:"12px 16px", marginBottom:16, fontSize:13, color:B.red, fontWeight:500 }}>
          {retireStock?.quantity > 1
            ? <>Retire some and the quantity goes down. Retire all {retireStock.quantity} and the record moves to the retired list.{retireStock.loaned > 0 && ` ${retireStock.loaned} checked out must come back before they can be retired.`}</>
            : retireStock?.loaned ? `${retireStock.loans[0].person || "Someone"} has this item. Return it before retiring it.`
            : "This item will be moved to the retired list and removed from active inventory."}
        </div>
        {retireSource && <FF label="Which ones?"><select style={inp} value={retireSource} onChange={e=>setRetireForm(f=>({...f, source:e.target.value, qty:""}))}>
          {(retireStock.free > 0 || retireSource === 'free') && <option value="free">Not in repair ({retireStock.free} free)</option>}
          {(retireStock.repairQty > 0 || retireSource === 'repair') && <option value="repair">In repair ({retireStock.repairQty})</option>}
          {(!retireStock.loaned || retireSource === 'all') && <option value="all">All {retireStock.quantity}</option>}
        </select></FF>}
        {retireStock?.quantity > 1 && retireSource !== 'all' && <QtyField label="How many to retire?" value={retireForm.qty} onChange={qty=>setRetireForm(f=>({...f, qty}))} max={retireMax} hint={`${stockBreakdown(showRetire)}. The purchase price and value stay as they are; edit the item to change them.`} />}
        <FF label="Reason"><select style={inp} value={retireForm.reason} onChange={e=>setRetireForm({...retireForm, reason:e.target.value})}>
          {Object.entries(RETIRE_REASONS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select></FF>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Retirement Date"><input style={inp} type="date" value={retireForm.date} onChange={e=>setRetireForm({...retireForm, date:e.target.value})}/></FF>
          <FF label="Recovery Value ($)"><input style={inp} type="number" value={retireForm.recoveryValue} onChange={e=>setRetireForm({...retireForm, recoveryValue:e.target.value})} placeholder="0.00"/></FF>
        </div>
        <FF label="Notes"><textarea style={{...inp, minHeight:60, resize:"vertical"}} value={retireForm.notes} onChange={e=>setRetireForm({...retireForm, notes:e.target.value})} placeholder="Optional details..."/></FF>
        <button onClick={handleRetire} disabled={saving||cannotRetire} style={{ ...btnD, width:"100%", opacity:(saving||cannotRetire)?.5:1, marginTop:4 }}>
          {saving ? "Processing..." : retireStock?.quantity > 1 ? `Retire ${retireQty || ""}` : "Retire Item"}
        </button>
      </Modal>

      {/* ═══ BULK CHECKOUT WARNING ═══ */}
      <Modal open={bulkModal === 'coWarn'} onClose={()=>setBulkModal(null)} title="Some items will be skipped">
        <div style={{ background:B.goldLight, borderRadius:10, padding:"12px 16px", marginBottom:16, fontSize:13, color:"#96750E", fontWeight:500 }}>
          {bulkSkipped} item{bulkSkipped !== 1 ? "s" : ""} cannot be checked out (none free) and will be skipped. Continue with {bulkCoReady.length} item{bulkCoReady.length !== 1 ? "s" : ""}?
        </div>
        {bulkCoReady.length === 0
          ? <p style={{ color:B.textLight, fontSize:13, textAlign:"center" }}>Nothing in your selection is free.</p>
          : <div style={{ display:"flex", gap:10, marginTop:4 }}>
              <button onClick={()=>setBulkModal('co')} style={{ ...btnP, flex:1 }}>Continue ({bulkCoReady.length})</button>
              <button onClick={()=>setBulkModal(null)} style={{ ...btnS, flex:1 }}>Cancel</button>
            </div>
        }
      </Modal>

      {/* ═══ BULK CHECKOUT FORM ═══ */}
      <Modal open={bulkModal === 'co'} onClose={()=>setBulkModal(null)} title={`Check Out ${bulkCoReady.length} Item${bulkCoReady.length !== 1 ? "s" : ""}`}>
        <div style={{ background:B.tealPale, borderRadius:10, padding:"10px 14px", marginBottom:14, fontSize:12, color:B.teal, fontFamily:f1 }}>
          These details apply to all selected items.
        </div>
        {bulkCoItems.some(noneFree) && <p role="alert" style={{ fontSize:12, color:B.red, fontWeight:600, margin:"0 0 14px" }}>
          No longer free, so left out: {bulkCoItems.filter(noneFree).map(i => i.description).join(", ")}.
        </p>}
        {bulkCoReady.filter(i => stockNow(i).quantity > 1).map(i => {
          const { free, quantity } = stockNow(i);
          return <QtyField key={i._docId} label={`How many: ${i.description}`} value={bulkCoQty[i._docId] ?? ""} onChange={qty=>setBulkData(d=>({...d, coQty:{...d.coQty, [i._docId]:qty}}))} max={free} hint={`${free} of ${quantity} are free.`} />;
        })}
        <FF label="Who's taking them?"><input style={inp} value={coForm.person} onChange={e=>setCoForm({...coForm, person:e.target.value})} placeholder="Person's name"/></FF>
        <FF label="Purpose"><input style={inp} value={coForm.purpose} onChange={e=>setCoForm({...coForm, purpose:e.target.value})} placeholder="e.g. Sunday worship"/></FF>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Ministry"><select style={inp} value={coForm.ministry} onChange={e=>setCoForm({...coForm, ministry:e.target.value})}>
            <option value="">— Select —</option>
            {ministries.map(m => <option key={m} value={m}>{m}</option>)}
          </select></FF>
          <FF label="Check-out Date"><input style={inp} type="date" value={coForm.date} onChange={e=>setCoForm({...coForm, date:e.target.value})}/></FF>
        </div>
        <FF label="Expected Return"><input style={inp} type="date" value={coForm.returnDate} onChange={e=>setCoForm({...coForm, returnDate:e.target.value})}/></FF>
        <button onClick={handleBulkCheckout} disabled={cannotBulkCheckout} style={{ ...btnP, width:"100%", opacity:cannotBulkCheckout?.5:1, marginTop:4 }}>
          {saving ? "Processing..." : `Check Out ${bulkCoReady.length} Item${bulkCoReady.length !== 1 ? "s" : ""}`}
        </button>
      </Modal>

      {/* ═══ BULK RETURN WARNING ═══ */}
      <Modal open={bulkModal === 'retWarn'} onClose={()=>setBulkModal(null)} title="Some items will be skipped">
        <div style={{ background:B.goldLight, borderRadius:10, padding:"12px 16px", marginBottom:16, fontSize:13, color:"#96750E", fontWeight:500 }}>
          {bulkSkipped > 0 && <>{bulkSkipped} item{bulkSkipped !== 1 ? "s are" : " is"} not checked out and will be skipped. </>}
          {bulkData.shared > 0 && <>{bulkData.shared} item{bulkData.shared !== 1 ? "s have" : " has"} several borrowers and will be skipped: open {bulkData.shared !== 1 ? "each one" : "it"} to choose whose is back. </>}
          Continue with {bulkRetItems.length} item{bulkRetItems.length !== 1 ? "s" : ""}?
        </div>
        {bulkRetItems.length === 0
          ? <p style={{ color:B.textLight, fontSize:13, textAlign:"center" }}>No returnable items in your selection.</p>
          : <div style={{ display:"flex", gap:10, marginTop:4 }}>
              <button onClick={()=>setBulkModal('ret')} style={{ ...btnP, flex:1 }}>Continue ({bulkRetItems.length})</button>
              <button onClick={()=>setBulkModal(null)} style={{ ...btnS, flex:1 }}>Cancel</button>
            </div>
        }
      </Modal>

      {/* ═══ BULK RETURN FORM ═══ */}
      <Modal open={bulkModal === 'ret'} onClose={()=>setBulkModal(null)} title={`Return ${bulkRetItems.length} Item${bulkRetItems.length !== 1 ? "s" : ""}`}>
        <div style={{ background:B.tealPale, borderRadius:10, padding:"10px 14px", marginBottom:14, fontSize:12, color:B.teal, fontFamily:f1 }}>
          This condition applies to all items being returned.
        </div>
        <FF label="Condition on Return"><select style={inp} value={bulkRetCondition} onChange={e=>setBulkData(d=>({...d,retCondition:e.target.value}))}>
          <option value="Good">Good — No issues</option>
          <option value="Fair">Fair — Minor wear</option>
          <option value="Poor">Poor — Needs attention</option>
          <option value="Damaged">Damaged — Needs repair</option>
        </select></FF>
        {bulkRetCondition === 'Damaged' && <p style={{ fontSize:12, color:B.textMid, margin:"0 0 14px" }}>Everything returned here will move to repair.</p>}
        <button onClick={handleBulkReturn} disabled={saving} style={{ ...btnP, width:"100%", opacity:saving?.5:1, marginTop:4 }}>
          {saving ? "Processing..." : `Return ${bulkRetItems.length} Item${bulkRetItems.length !== 1 ? "s" : ""}`}
        </button>
      </Modal>

      {/* ═══ BULK LOCATION MODAL ═══ */}
      <Modal open={bulkModal === 'loc'} onClose={()=>setBulkModal(null)} title={`Change Location (${selectedItems.length} item${selectedItems.length !== 1 ? "s" : ""})`}>
        <FF label="Move to Location"><select style={inp} value={bulkNewLoc} onChange={e=>setBulkData(d=>({...d,newLoc:e.target.value,newSpot:''}))}>
          <option value="">— Select location —</option>
          {locations.map(l => <option key={l} value={l}>{l}</option>)}
        </select></FF>
        <SpotField value={bulkNewSpot} onChange={spot=>setBulkData(d=>({...d,newSpot:spot}))} location={bulkNewLoc} records={records} />
        <p style={{ fontSize:12, color:B.textMid, margin:"-8px 0 14px" }}>Leave the spot blank to clear it. The old one no longer applies.</p>
        <button onClick={handleBulkLocation} disabled={saving||!bulkNewLoc} style={{ ...btnP, width:"100%", opacity:(saving||!bulkNewLoc)?.5:1, marginTop:4 }}>
          {saving ? "Moving..." : `Move ${selectedItems.length} Item${selectedItems.length !== 1 ? "s" : ""}`}
        </button>
      </Modal>

      <ConfirmHost />
      {undo && <UndoToast {...undo} onDismiss={() => setUndo(null)} />}
    </div>
  );
}
