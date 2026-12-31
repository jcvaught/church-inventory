import { useState, useContext, useMemo, useEffect } from 'react';
import { app } from '../firebase.js';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { B, f1, inp, btnP, btnS, btnD } from '../components/brand/tokens.js';
import { MobileCtx } from '../hooks/useMobile.js';
import { Modal } from '../components/primitives/Modal.jsx';
import { PhotoPicker } from '../components/primitives/PhotoPicker.jsx';
import { FF } from '../components/primitives/FF.jsx';
import { useFlash, FlashToast } from '../components/primitives/FlashToast.jsx';
import { useConfirm } from '../components/primitives/ConfirmDialog.jsx';
import { exportSuppliesCSV } from '../utils/csv.js';
import { isCounted, isLowStock, stockLevel, stockText, parseCount } from '../lib/supplyStock.js';
import { matchesSearch, liveFilter, locationForSpace, generateId, canonicalSpot, placeText, changedPlace } from '../lib/inventoryView.js';
import { wholeUnits } from '../lib/itemStock.js';
import { SpotField } from '../components/SpotField.jsx';
import { useRecordHistory } from '../hooks/useRecordHistory.js';
import { canManageSupply } from '../utils/roleHelpers.js';

const LEVEL_WORDS = { uncounted: 'Not counted', out: 'Out of stock', low: 'Low stock', ok: 'In stock' };
const alertText = (s) => (s.minQuantity == null ? 'No low-stock alert' : `Min: ${s.minQuantity}`);

export function SuppliesPage({ store, userProfile }) {
  const { supplies, settings, items, rooms, addSupply, moveSupplyToItem, updateSupply, useSupply, restockSupply, setSupplyCount, deleteSupply, addListEntry } = store;
  const records = useMemo(() => [...items, ...supplies], [items, supplies]); // IDs and spots are shared by both lists
  const activeRooms = useMemo(() => (rooms || []).filter(r => r.active !== false), [rooms]);
  const isMobile = useContext(MobileCtx);

  const [search, setSearch] = useState("");
  // The Dashboard's "See all low-stock supplies" opens the page on exactly that list,
  // so the remembered location and Space filters are dropped.
  const [openedLow] = useState(() => sessionStorage.getItem("sup_showLow") === "1");
  useEffect(() => { sessionStorage.removeItem("sup_showLow"); }, []);
  const [showLowOnly, setShowLowOnly] = useState(openedLow);
  const [savedLocationFilter, setLocationFilter] = useState(() => (!openedLow && localStorage.getItem("sup_locationFilter")) || "");
  const [savedSpaceFilter, setSpaceFilter] = useState(() => (!openedLow && localStorage.getItem("sup_spaceFilter")) || "");
  const [sortBy, setSortBy] = useState(() => localStorage.getItem("sup_sortBy") === "za" ? "za" : "az");

  // Modals
  const [showAdd, setShowAdd] = useState(false);
  const [showEditSupply, setShowEditSupply] = useState(null); // supply object
  const [useTarget, setShowUse] = useState(null);
  const [restockTarget, setShowRestock] = useState(null);
  const [countTarget, setShowCount] = useState(null);
  // Follow the live record, so the dialogs show stock as it is now, not as it was when opened.
  const liveSupply = (target) => target && (supplies.find(s => s._docId === target._docId) || target);
  const showUse = liveSupply(useTarget);
  const showRestock = liveSupply(restockTarget);
  const showCount = liveSupply(countTarget);
  const [showHistory, setShowHistory] = useState(null); // supply object
  const [openedDetail, setShowDetail] = useState(null); // supply object (read-only)
  const showDetail = liveSupply(openedDetail);
  const detailGone = !!openedDetail && !supplies.some(s => s._docId === openedDetail._docId);

  // Forms
  const emptySupply = { supplyId:"", description:"", location:"", spot:"", notes:"", roomDocId:"", roomName:"", ministry:"", quantity:"", minQuantity:"", unit:"each", tags:[] };

  function toggleSupTag(form, setForm, tag) {
    setForm(prev => ({ ...prev, tags: prev.tags.includes(tag) ? prev.tags.filter(t => t !== tag) : [...prev.tags, tag] }));
  }
  async function addNewTag(setForm) {
    const tag = newTagInput.trim();
    if (!tag || tagOptions.map(t => t.toLowerCase()).includes(tag.toLowerCase())) return;
    if (!await addListEntry('tags', tag)) return; // the store already said why
    setForm(prev => ({ ...prev, tags: [...prev.tags, tag] }));
    setNewTagInput("");
  }
  const [supForm, setSupForm] = useState(emptySupply);
  const [supIdTouched, setSupIdTouched] = useState(false);
  const [editSupForm, setEditSupForm] = useState(emptySupply);
  const [useForm, setUseForm] = useState({ qty:"1", purpose:"" });
  const [restockForm, setRestockForm] = useState({ qty:"", source:"" });
  const [countForm, setCountForm] = useState({ quantity:"", minQuantity:"" });
  const [saving, setSaving] = useState(false);
  const { msg, flash, flashError, clearFlash } = useFlash();
  const { confirm, ConfirmHost } = useConfirm();
  const [photoPreview, setPhotoPreview] = useState(null);
  const [identifying, setIdentifying] = useState(false);

  const locations = settings?.locations || [];
  const ministries = settings?.ministries || [];
  const tagOptions = settings?.tags || [];
  const userId = userProfile?.id || userProfile?.uid;
  const userName = userProfile?.name ?? '';
  const isAdmin = userProfile?.role === "admin";
  const isManager = userProfile?.role === "manager";

  const [chosenTag, setTagFilter] = useState("");
  const locationFilter = liveFilter(savedLocationFilter, locations, "");
  const spaceFilter = liveFilter(savedSpaceFilter, activeRooms.map(r => r._docId), "");
  const tagFilter = liveFilter(chosenTag, tagOptions, "");
  const [newTagInput, setNewTagInput] = useState("");
  const [showMoveToItem, setShowMoveToItem] = useState(null);
  const [moveItemForm, setMoveItemForm] = useState({ itemId: "", notes: "", quantity: "1" });


  const history = useRecordHistory(store, showHistory, showHistory?.supplyId);

  useEffect(() => { localStorage.setItem("sup_locationFilter", savedLocationFilter); }, [savedLocationFilter]);
  useEffect(() => { localStorage.setItem("sup_spaceFilter", savedSpaceFilter); }, [savedSpaceFilter]);
  useEffect(() => { localStorage.setItem("sup_sortBy", sortBy); }, [sortBy]);

  // Link a supply to a reservable Space (room-scoped inventory, Shape A — mirrors
  // ItemsPage). Denormalizes the room name; may fill a blank location (locationForSpace).
  function handleSelectSpace(setForm, docId) {
    const room = activeRooms.find(r => r._docId === docId);
    setForm(f => ({ ...f, roomDocId: docId, roomName: room?.name || "", location: locationForSpace(f.location, room?.name, locations) }));
  }

  // ── AI Supply Identification ──
  async function handleIdentify(file) {
    if (!file) return;
    setIdentifying(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = e => resolve(e.target.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const identify = httpsCallable(getFunctions(app), 'identifyItem');
      const result = await identify({ imageBase64: base64, mediaType: file.type || 'image/jpeg' });
      if (result.data?.description) {
        const desc = result.data.description;
        setSupForm(f => {
          const u = { ...f, description: desc };
          if (!supIdTouched) u.supplyId = generateId(desc, records);
          return u;
        });
      } else {
        flashError('Could not identify item — try again or enter manually.');
      }
    } catch {
      flashError('Identification failed — try again or enter manually.');
    } finally {
      setIdentifying(false);
    }
  }

  // Filter + sort
  const filtered = useMemo(() => {
    const out = supplies.filter(s => {
      if (!matchesSearch(s, search)) return false;
      if (showLowOnly && !isLowStock(s)) return false;
      if (tagFilter && !(s.tags || []).includes(tagFilter)) return false;
      if (locationFilter && (s.location || "") !== locationFilter) return false;
      if (spaceFilter && (s.roomDocId || "") !== spaceFilter) return false;
      return true;
    });
    return sortBy === "za" ? out.reverse() : out; // the store already sorts A–Z
  }, [supplies, search, showLowOnly, tagFilter, locationFilter, spaceFilter, sortBy]);

  const lowCount = supplies.filter(isLowStock).length;

  // ── Add ──
  async function handleAdd() {
    if (!supForm.supplyId.trim() || !supForm.description.trim()) return;
    if (supForm.supplyId.trim().length < 3) { flashError("Supply ID must be at least 3 characters."); return; }
    const duplicate = supplies.find(s => s.supplyId === supForm.supplyId.trim());
    if (duplicate) { flashError(`Supply ID "${supForm.supplyId.trim()}" already exists. Use a unique ID.`); return; }
    const quantity = parseCount(supForm.quantity), minQuantity = parseCount(supForm.minQuantity);
    if (quantity === undefined) { flashError("Quantity cannot be negative."); return; }
    if (minQuantity === undefined) { flashError("Minimum quantity cannot be negative."); return; }
    setSaving(true);
    const ok = await addSupply({
      supplyId: supForm.supplyId.trim(),
      description: supForm.description.trim(),
      location: supForm.location,
      spot: canonicalSpot(supForm.spot, records, supForm.location),
      roomDocId: supForm.roomDocId || "",
      roomName: supForm.roomName || "",
      ministry: supForm.ministry,
      quantity,
      minQuantity,
      unit: supForm.unit || "each",
      tags: supForm.tags || [],
      notes: supForm.notes.trim()
    }, userId, userName);
    if (!ok) { setSaving(false); return; } // the store already said why; keep the form
    setShowAdd(false);
    setSupForm(emptySupply);
        setPhotoPreview(null);
    setSaving(false);
    flash("Supply added!");
  }

  // ── Edit Supply ──
  async function handleEditSupply() {
    if (!showEditSupply || !editSupForm.description.trim()) return;
    const counted = parseCount(editSupForm.quantity), minQuantity = parseCount(editSupForm.minQuantity);
    if (minQuantity === undefined) { flashError("Minimum quantity cannot be negative."); return; }
    if (isAdmin && counted === undefined) { flashError("Quantity cannot be negative."); return; }
    setSaving(true);
    const updates = changedPlace({
      supplyId: showEditSupply.supplyId,
      description: editSupForm.description.trim(),
      location: editSupForm.location,
      spot: canonicalSpot(editSupForm.spot, records, editSupForm.location, [showEditSupply._docId]),
      roomDocId: editSupForm.roomDocId || "",
      roomName: editSupForm.roomName || "",
      ministry: editSupForm.ministry,
      unit: editSupForm.unit || "each",
      tags: editSupForm.tags || [],
      notes: editSupForm.notes.trim()
    }, showEditSupply);
    // Only a changed count or alert level is written: sending the opened one back would
    // undo stock used or counted by someone else while this form was open.
    if (minQuantity !== (showEditSupply.minQuantity ?? null)) updates.minQuantity = minQuantity;
    if (isAdmin && counted !== (showEditSupply.quantity ?? null)) updates.quantity = counted;
    const ok = await updateSupply(showEditSupply._docId, updates, userId, userName, showEditSupply);
    if (!ok) { setSaving(false); return; } // the store already said why; keep the form
    setShowEditSupply(null);
    setSaving(false);
    flash("Supply updated!");
  }

  // ── Use ──
  async function handleUse() {
    if (!showUse || !useForm.qty || Number(useForm.qty) <= 0) return;
    if (isCounted(showUse) && Number(useForm.qty) > showUse.quantity) { flashError("Cannot exceed current stock."); return; }
    setSaving(true);
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const ok = await useSupply(showUse._docId, {
      qty: useForm.qty,
      purpose: useForm.purpose
    }, userId, userName);
    if (!ok) { setSaving(false); return; } // the store already said why; keep the form
    setShowUse(null);
    setUseForm({ qty:"1", purpose:"" });
    setSaving(false);
    flash("Usage logged!");
  }

  // ── Restock ──
  async function handleRestock() {
    if (!showRestock || !restockForm.qty || Number(restockForm.qty) <= 0) return;
    setSaving(true);
    const ok = await restockSupply(showRestock._docId, {
      qty: restockForm.qty,
      source: restockForm.source
    }, userId, userName);
    if (!ok) { setSaving(false); return; } // the store already said why; keep the form
    setShowRestock(null);
    setRestockForm({ qty:"", source:"" });
    setSaving(false);
    flash("Supply restocked!");
  }

  // ── Set the first count ──
  async function handleSetCount() {
    if (!showCount) return;
    setSaving(true);
    const ok = await setSupplyCount(showCount._docId, countForm, userId);
    setSaving(false);
    if (!ok) return; // the store already said why; keep the form
    setShowCount(null);
    flash("Count saved!");
  }

  // ── Delete ──
  async function handleDelete(s) {
    const ok = await confirm({
      title: 'Delete supply?',
      message: <>Permanently delete <strong>{s.description}</strong> ({s.supplyId}). Activity history is preserved, but the supply itself cannot be recovered.</>,
      confirmLabel: 'Delete',
      danger: true,
      typeToConfirm: s.supplyId,
    });
    if (!ok) return;
    if (!await deleteSupply(s._docId, s.supplyId, userId, userName)) return;
    setShowDetail(null);
    flash("Supply deleted.");
  }

  // ── Move to Inventory ──
  async function handleMoveToItem() {
    if (!showMoveToItem) return;
    const id = moveItemForm.itemId.trim();
    if (id.length < 3) { flashError("Item ID must be at least 3 characters."); return; }
    if (items.some(i => i.itemId === id)) { flashError("An item with that ID already exists."); return; }
    const quantity = wholeUnits(moveItemForm.quantity);
    if (!quantity) { flashError("Quantity must be a whole number of 1 or more."); return; }
    setSaving(true);
    // An untouched count is read from the current record when it moves.
    const ok = await moveSupplyToItem(showMoveToItem._docId, { itemId: id, notes: moveItemForm.notes, quantity: quantity === showMoveToItem.quantity ? undefined : quantity }, userId);
    setSaving(false);
    if (!ok) return;
    setShowMoveToItem(null);
    flash("Moved to inventory.");
  }

  function openEdit(s) {
    setEditSupForm({ supplyId:s.supplyId, description:s.description, location:s.location||"", spot:s.spot||"", notes:s.notes||"", roomDocId:s.roomDocId||"", roomName:s.roomName||"", ministry:s.ministry||"", quantity:s.quantity??"", minQuantity:s.minQuantity??"", unit:s.unit||"each", tags:s.tags||[] });
    setShowEditSupply(s);
  }
  function openUse(s) { setUseForm({ qty:"1", purpose:"" }); setShowUse(s); }
  function openCount(s) { setCountForm({ quantity:"", minQuantity:s.minQuantity??"" }); setShowCount(s); }
  function openRestock(s) { setRestockForm({ qty:"", source:"" }); setShowRestock(s); }

  // The everyday actions, shared by the card and the detail window.
  function supplyActions(s, beforeOpen = () => {}) {
    const size = { flex:"1 1 72px", padding:"8px 10px", fontSize:13, minHeight:isMobile?44:36 };
    const none = !(s.quantity > 0);
    return <>
      <button onClick={()=>{beforeOpen();setShowHistory(s);}} style={{ ...btnS, ...size }}>History</button>
      {canManageSupply(userProfile) && <button onClick={()=>{beforeOpen();openEdit(s);}} style={{ ...btnS, ...size }}>Edit</button>}
      {isCounted(s) ? <>
        <button disabled={none} title={none ? "None in stock" : undefined} onClick={()=>{beforeOpen();openUse(s);}} style={{ ...btnS, ...size, ...(none && { opacity:.5, cursor:"not-allowed" }) }}>Use</button>
        <button onClick={()=>{beforeOpen();openRestock(s);}} style={{ ...btnP, ...size }}>Restock</button>
      </> : <button onClick={()=>{beforeOpen();openCount(s);}} style={{ ...btnP, ...size }}>Set count</button>}
    </>;
  }

  // Stock level indicator. Audit 2026-05-24 Phase 4 — added progressbar
  // semantics + status word in the aria-label so screen-reader users hear
  // "Out of stock"/"Low stock"/"In stock" instead of just the colored fill.
  function StockBar({ supply }) {
    const level = stockLevel(supply);
    if (level === 'uncounted') return <div style={{ fontSize:13, fontWeight:600, fontFamily:f1, color:B.textMid }}>Not counted</div>;
    const { quantity, minQuantity } = supply;
    const pct = minQuantity > 0 ? Math.min(100, (quantity / (minQuantity * 2)) * 100) : quantity > 0 ? 100 : 0;
    const isLow = level === 'low';
    const isEmpty = level === 'out';
    const max = minQuantity > 0 ? minQuantity * 2 : Math.max(quantity, 1);
    return (
      <div
        role="progressbar"
        aria-valuenow={quantity}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={`${LEVEL_WORDS[level]}: ${quantity}${minQuantity == null ? '' : ` of ${minQuantity} minimum`}`}
        style={{ display:"flex", alignItems:"center", gap:10, minWidth:120 }}>
        <div style={{ flex:1, height:6, borderRadius:3, background:B.sand, overflow:"hidden" }}>
          <div style={{
            height:"100%", borderRadius:3, transition:"width 0.3s",
            width: pct+"%",
            background: isEmpty ? B.red : isLow ? B.gold : B.teal
          }}/>
        </div>
        <span aria-hidden="true" style={{ fontSize:13, fontWeight:700, fontFamily:f1, minWidth:24, textAlign:"right",
          color: isEmpty ? B.red : isLow ? "#96750E" : B.teal
        }}>{quantity}</span>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20, flexWrap:"wrap", gap:12 }}>
        <h2 style={{ fontFamily:f1, fontSize:22, fontWeight:700, color:B.navy, margin:0 }}>Supplies & Consumables</h2>
        <div style={{ display:"flex", gap:8 }}>
          {supplies.length > 0 && <button aria-label="Export supplies as CSV" onClick={()=>exportSuppliesCSV(supplies)} style={{ ...btnS, fontSize:13, padding:"9px 18px" }}>⬇ Export CSV</button>}
          {(isAdmin || isManager) && <button onClick={()=>{setSupForm(emptySupply);setSupIdTouched(false);setShowAdd(true);}} style={btnP}>+ Add Supply</button>}
        </div>
      </div>

      <FlashToast msg={msg} onClose={clearFlash} />

      {/* Low Stock Banner */}
      {(lowCount > 0 || showLowOnly) && (
        <div style={{ background:"#FFF8E1", border:"1px solid #FFECB3", borderLeft:"4px solid "+B.gold, borderRadius:14, padding:"14px 20px", marginBottom:16, display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
          <span style={{ fontSize:14, fontWeight:600, color:"#96750E", fontFamily:f1 }}>⚠️ {lowCount} supply {lowCount!==1?"items":"item"} at or below minimum stock</span>
          <button onClick={()=>setShowLowOnly(!showLowOnly)} style={{ ...btnS, padding:"6px 14px", fontSize:12, borderColor:"#FFECB3", color:"#96750E" }}>
            {showLowOnly ? "Show all" : "Show low stock only"}
          </button>
        </div>
      )}

      {/* Search */}
      <div style={{ background:B.white, borderRadius:14, padding:"16px 20px", border:"1px solid "+B.sand, marginBottom:16, boxShadow:"0 1px 3px rgba(27,42,74,0.06)" }}>
        <div style={{ position:"relative", marginBottom:10 }}>
          <input
            style={{...inp, paddingLeft:36}}
            aria-label="Search supplies"
            placeholder="Search by name, ID, place, tag, or notes..."
            value={search} onChange={e=>setSearch(e.target.value)}
          />
          <span aria-hidden="true" style={{ position:"absolute", left:12, top:"50%", transform:"translateY(-50%)", fontSize:14, color:B.textLight }}>🔍</span>
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom: tagOptions.length > 0 ? 10 : 0 }}>
          <select aria-label="Filter by location" style={{ ...inp, flex:1, minWidth:140 }} value={locationFilter} onChange={e=>setLocationFilter(e.target.value)}>
            <option value="">All locations</option>
            {locations.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
          {activeRooms.length > 0 && (
            <select aria-label="Filter by space" style={{ ...inp, flex:1, minWidth:140 }} value={spaceFilter} onChange={e=>setSpaceFilter(e.target.value)}>
              <option value="">All Spaces</option>
              {activeRooms.map(r => <option key={r._docId} value={r._docId}>{r.name}</option>)}
            </select>
          )}
          <select aria-label="Sort supplies" style={{ ...inp, flex:1, minWidth:140 }} value={sortBy} onChange={e=>setSortBy(e.target.value)}>
            <option value="az">Sort: Name (A–Z)</option>
            <option value="za">Sort: Name (Z–A)</option>
          </select>
        </div>
        {tagOptions.length > 0 && (
          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
            {tagOptions.map(t => (
              <button key={t} type="button" aria-pressed={tagFilter === t} onClick={()=>setTagFilter(tagFilter === t ? "" : t)}
                style={{ padding:"4px 12px", borderRadius:20, fontSize:12, fontFamily:f1, fontWeight:500, cursor:"pointer", border: tagFilter===t ? "1px solid "+B.teal : "1px solid "+B.sand, background: tagFilter===t ? B.tealPale : B.white, color: tagFilter===t ? B.teal : B.textMid }}>
                {t}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Supply Cards */}
      {filtered.length === 0 ? (
        <div style={{ background:B.white, borderRadius:18, padding:"48px 32px", border:"1px solid "+B.sand, textAlign:"center" }}>
          <div style={{ fontSize:48, marginBottom:16 }}>📦</div>
          <h3 style={{ fontFamily:f1, color:B.navy, margin:"0 0 8px", fontSize:18 }}>
            {supplies.length === 0 ? "No supplies tracked yet" : "No supplies match your filters"}
          </h3>
          <p style={{ color:B.textLight, fontSize:14 }}>
            {supplies.length === 0 ? "Add your first consumable supply to start tracking." : "Try adjusting your search or filters."}
          </p>
        </div>
      ) : (
        <div style={{ display:"grid", gridTemplateColumns:isMobile?"1fr":"repeat(auto-fill, minmax(320px, 1fr))", gap:12, maxWidth:1600, margin:"0 auto" }}>
          {filtered.map(s => {
            const isEmpty = stockLevel(s) === 'out';
            const isLow = isEmpty || stockLevel(s) === 'low';
            return (
              <div key={s._docId} onClick={()=>setShowDetail(s)}
                onMouseEnter={e=>e.currentTarget.style.boxShadow="0 4px 16px rgba(27,42,74,0.12)"}
                onMouseLeave={e=>e.currentTarget.style.boxShadow="0 1px 3px rgba(27,42,74,0.06)"}
                style={{
                background:B.white, borderRadius:14, padding:"18px 20px",
                border: isEmpty ? "1px solid #FECACA" : isLow ? "1px solid #FFECB3" : "1px solid "+B.sand,
                boxShadow:"0 1px 3px rgba(27,42,74,0.06)",
                transition:"all 0.15s", cursor:"pointer"
              }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:12 }}>
                  <div style={{ minWidth:0 }}>
                    {/* The keyboard way in: its click bubbles to the card, which opens the details. */}
                    <button type="button" style={{ display:"block", padding:0, border:"none", background:"none", cursor:"pointer", textAlign:"left", fontFamily:"inherit", fontWeight:600, fontSize:14, color:B.navy, overflowWrap:"anywhere" }}>{s.description || "Unnamed"}</button>
                    <div style={{ fontSize:12, color:B.textLight, display:"flex", flexWrap:"wrap", gap:8, marginTop:2 }}>
                      <span style={{ fontFamily:"monospace", letterSpacing:1 }}>{s.supplyId}</span>
                      {placeText(s) && <span>📍 {placeText(s)}</span>}
                    </div>
                  </div>
                  {isLow && (
                    <span style={{
                      padding:"3px 10px", borderRadius:20, fontSize:11, fontWeight:700, fontFamily:f1,
                      background: isEmpty ? B.redPale : "#FFF8E1",
                      color: isEmpty ? B.red : "#96750E"
                    }}>{isEmpty ? "OUT" : "LOW"}</span>
                  )}
                </div>

                <StockBar supply={s} />

                {s.tags?.length > 0 && (
                  <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginTop:8 }}>
                    {s.tags.map(t => <span key={t} style={{ padding:"2px 8px", borderRadius:20, background:B.warmGray, fontSize:11, color:B.textMid, fontFamily:f1, fontWeight:500 }}>{t}</span>)}
                  </div>
                )}

                <div style={{ fontSize:12, color:B.textLight, fontFamily:f1, marginTop:10 }}>
                  {alertText(s)} · {s.unit || "each"}
                  {s.lastRestocked && ` · Restocked ${s.lastRestocked.split("T")[0]}`}
                </div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginTop:12 }} onClick={e=>e.stopPropagation()}>
                  {supplyActions(s)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ═══ ADD SUPPLY MODAL ═══ */}
      <Modal open={showAdd} onClose={()=>{ setShowAdd(false); setSupForm(emptySupply); setSupIdTouched(false); setPhotoPreview(null); }} title="Add New Supply">
        <FF label="Description">
          <input style={inp} value={supForm.description} onChange={e=>{const d=e.target.value;setSupForm(f=>{const u={...f,description:d};if(!supIdTouched)u.supplyId=generateId(d,records);return u;});}} placeholder="e.g. AA Batteries" autoFocus/>
          <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap", marginTop:8 }}>
            <PhotoPicker id="photo-sup-add" label={identifying ? "Identifying…" : "✨ Identify Item"} disabled={identifying} onFile={f=>{setPhotoPreview(URL.createObjectURL(f));handleIdentify(f);}} />
          </div>
          {photoPreview && <img src={photoPreview} alt="preview" style={{ marginTop:8, maxWidth:"100%", maxHeight:120, borderRadius:8, objectFit:"cover" }}/>}
        </FF>
        <FF label="Supply ID"><input style={{...inp, fontFamily:"monospace", letterSpacing:1}} value={supForm.supplyId} onChange={e=>{setSupIdTouched(true);setSupForm({...supForm,supplyId:e.target.value.toUpperCase()});}} placeholder="Auto-filled from description"/></FF>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Location"><select style={inp} value={supForm.location} onChange={e=>setSupForm({...supForm, location:e.target.value, spot:supForm.location?"":supForm.spot})}>
            <option value="">— Select —</option>
            {locations.map(l => <option key={l} value={l}>{l}</option>)}
          </select></FF>
          <FF label="Ministry"><select style={inp} value={supForm.ministry} onChange={e=>setSupForm({...supForm, ministry:e.target.value})}>
            <option value="">— Select —</option>
            {ministries.map(m => <option key={m} value={m}>{m}</option>)}
          </select></FF>
        </div>
        <SpotField value={supForm.spot} onChange={spot=>setSupForm(f=>({...f, spot}))} location={supForm.location} records={records} />
        {activeRooms.length > 0 && (
          <FF label="Space (optional)">
            <select style={inp} value={supForm.roomDocId} onChange={e=>handleSelectSpace(setSupForm, e.target.value)}>
              <option value="">— Not in a reservable space —</option>
              {activeRooms.map(r => <option key={r._docId} value={r._docId}>{r.name}</option>)}
            </select>
            <div style={{ fontSize:12, color:B.textLight, marginTop:4 }}>Link to a room to track what's stocked in each space.</div>
          </FF>
        )}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:12 }}>
          <FF label="Starting Qty"><input style={inp} type="number" min="0" placeholder="Not counted" value={supForm.quantity} onChange={e=>setSupForm({...supForm, quantity:e.target.value})}/></FF>
          <FF label="Min Qty (alert)"><input style={inp} type="number" min="0" placeholder="No alert" value={supForm.minQuantity} onChange={e=>setSupForm({...supForm, minQuantity:e.target.value})}/></FF>
          <FF label="Unit"><select style={inp} value={supForm.unit} onChange={e=>setSupForm({...supForm, unit:e.target.value})}>
            <option value="each">Each</option><option value="pack">Pack</option><option value="box">Box</option><option value="roll">Roll</option><option value="ream">Ream</option><option value="case">Case</option><option value="gallon">Gallon</option><option value="bottle">Bottle</option>
          </select></FF>
        </div>
        <FF label="Tags">
          <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom: tagOptions.length > 0 ? 8 : 0 }}>
            {tagOptions.map(t => (
              <button key={t} type="button" onClick={()=>toggleSupTag(supForm, setSupForm, t)}
                style={{ padding:"5px 12px", borderRadius:20, fontSize:12, fontFamily:f1, fontWeight:500, cursor:"pointer", border: supForm.tags.includes(t) ? "1px solid "+B.teal : "1px solid "+B.sand, background: supForm.tags.includes(t) ? B.tealPale : B.white, color: supForm.tags.includes(t) ? B.teal : B.textMid }}>
                {t}
              </button>
            ))}
          </div>
          <div style={{ display:"flex", gap:6 }}>
            <input style={{ ...inp, flex:1, fontSize:12, padding:"5px 10px" }} placeholder="New tag…" value={newTagInput} onChange={e=>setNewTagInput(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter"){e.preventDefault();addNewTag(setSupForm);}}} />
            <button type="button" onClick={()=>addNewTag(setSupForm)} style={{ ...btnS, padding:"5px 12px", fontSize:12, whiteSpace:"nowrap" }}>+ Add</button>
          </div>
        </FF>
        <FF label="Notes"><textarea style={{...inp, minHeight:60, resize:"vertical"}} value={supForm.notes} onChange={e=>setSupForm({...supForm, notes:e.target.value})} placeholder="Optional notes..."/></FF>
        <button onClick={handleAdd} disabled={saving||!supForm.supplyId.trim()||!supForm.description.trim()} style={{ ...btnP, width:"100%", opacity:(saving||!supForm.supplyId.trim()||!supForm.description.trim())?.5:1, marginTop:4 }}>
          {saving ? "Saving..." : "Add Supply"}
        </button>
      </Modal>

      {/* ═══ EDIT SUPPLY MODAL ═══ */}
      <Modal open={!!showEditSupply} onClose={()=>setShowEditSupply(null)} title={`Edit Supply: ${showEditSupply?.supplyId||""}`}>
        <FF label="Description"><input style={inp} value={editSupForm.description} onChange={e=>setEditSupForm({...editSupForm, description:e.target.value})} placeholder="e.g. AA Batteries"/></FF>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Location"><select style={inp} value={editSupForm.location} onChange={e=>setEditSupForm({...editSupForm, location:e.target.value, spot:editSupForm.location?"":editSupForm.spot})}>
            <option value="">— Select —</option>
            {locations.map(l => <option key={l} value={l}>{l}</option>)}
          </select></FF>
          <FF label="Ministry"><select style={inp} value={editSupForm.ministry} onChange={e=>setEditSupForm({...editSupForm, ministry:e.target.value})}>
            <option value="">— Select —</option>
            {ministries.map(m => <option key={m} value={m}>{m}</option>)}
          </select></FF>
        </div>
        <SpotField value={editSupForm.spot} onChange={spot=>setEditSupForm(f=>({...f, spot}))} location={editSupForm.location} records={records} />
        {activeRooms.length > 0 && (
          <FF label="Space (optional)">
            <select style={inp} value={editSupForm.roomDocId} onChange={e=>handleSelectSpace(setEditSupForm, e.target.value)}>
              <option value="">— Not in a reservable space —</option>
              {activeRooms.map(r => <option key={r._docId} value={r._docId}>{r.name}</option>)}
            </select>
            <div style={{ fontSize:12, color:B.textLight, marginTop:4 }}>Link to a room to track what's stocked in each space.</div>
          </FF>
        )}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Min Qty (alert)"><input style={inp} type="number" min="0" placeholder="No alert" value={editSupForm.minQuantity} onChange={e=>setEditSupForm({...editSupForm, minQuantity:e.target.value})}/></FF>
          <FF label="Unit"><select style={inp} value={editSupForm.unit} onChange={e=>setEditSupForm({...editSupForm, unit:e.target.value})}>
            <option value="each">Each</option><option value="pack">Pack</option><option value="box">Box</option><option value="roll">Roll</option><option value="ream">Ream</option><option value="case">Case</option><option value="gallon">Gallon</option><option value="bottle">Bottle</option>
          </select></FF>
        </div>
        {isAdmin && (
          <FF label="Current Quantity (admin correction)">
            <input style={inp} type="number" min="0" placeholder="Not counted" value={editSupForm.quantity} onChange={e=>setEditSupForm({...editSupForm, quantity:e.target.value})}/>
          </FF>
        )}
        <FF label="Tags">
          <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom: tagOptions.length > 0 ? 8 : 0 }}>
            {tagOptions.map(t => (
              <button key={t} type="button" onClick={()=>toggleSupTag(editSupForm, setEditSupForm, t)}
                style={{ padding:"5px 12px", borderRadius:20, fontSize:12, fontFamily:f1, fontWeight:500, cursor:"pointer", border: editSupForm.tags.includes(t) ? "1px solid "+B.teal : "1px solid "+B.sand, background: editSupForm.tags.includes(t) ? B.tealPale : B.white, color: editSupForm.tags.includes(t) ? B.teal : B.textMid }}>
                {t}
              </button>
            ))}
          </div>
          <div style={{ display:"flex", gap:6 }}>
            <input style={{ ...inp, flex:1, fontSize:12, padding:"5px 10px" }} placeholder="New tag…" value={newTagInput} onChange={e=>setNewTagInput(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter"){e.preventDefault();addNewTag(setEditSupForm);}}} />
            <button type="button" onClick={()=>addNewTag(setEditSupForm)} style={{ ...btnS, padding:"5px 12px", fontSize:12, whiteSpace:"nowrap" }}>+ Add</button>
          </div>
        </FF>
        <FF label="Notes"><textarea style={{...inp, minHeight:60, resize:"vertical"}} value={editSupForm.notes} onChange={e=>setEditSupForm({...editSupForm, notes:e.target.value})} placeholder="Optional notes..."/></FF>
        <button onClick={handleEditSupply} disabled={saving||!editSupForm.description.trim()} style={{ ...btnP, width:"100%", opacity:(saving||!editSupForm.description.trim())?.5:1, marginTop:4 }}>
          {saving ? "Saving..." : "Save Changes"}
        </button>
        {canManageSupply(userProfile) && (
          <button type="button" onClick={()=>{ const autoId = generateId(showEditSupply.description||"", records); setShowEditSupply(null); setMoveItemForm({ itemId:autoId, notes:"", quantity:String(wholeUnits(showEditSupply.quantity) || 1) }); setShowMoveToItem(showEditSupply); }} style={{ background:"none", border:"none", color:B.textLight, fontSize:12, cursor:"pointer", width:"100%", marginTop:8, fontFamily:f1 }}>
            Move to Inventory →
          </button>
        )}
      </Modal>

      {/* ═══ MOVE TO INVENTORY MODAL ═══ */}
      <Modal open={!!showMoveToItem} onClose={()=>setShowMoveToItem(null)} title={`Move to Inventory: ${showMoveToItem?.description||""}`}>
        <p style={{ fontSize:13, color:B.textMid, marginBottom:16 }}>
          Description, count, location, spot, ministry, tags, and notes will carry over. The supply record will be permanently deleted.
        </p>
        <FF label="Item ID" required>
          <input style={{...inp, fontFamily:"monospace", letterSpacing:1}} value={moveItemForm.itemId} onChange={e=>setMoveItemForm({...moveItemForm, itemId:e.target.value.toUpperCase()})} placeholder="Auto-filled from description" autoFocus/>
        </FF>
        <FF label="Quantity">
          <input style={inp} type="number" inputMode="numeric" min="1" step="1" value={moveItemForm.quantity} onChange={e=>setMoveItemForm({...moveItemForm, quantity:e.target.value})}/>
          {showMoveToItem && !wholeUnits(showMoveToItem.quantity) && <div style={{ fontSize:12, color:B.textLight, marginTop:4 }}>This supply has {isCounted(showMoveToItem) ? `a count of ${showMoveToItem.quantity}` : "no count"}. An item needs a whole number of 1 or more.</div>}
        </FF>
        <FF label="Notes (replaces the current notes)">
          <textarea style={{...inp, minHeight:60, resize:"vertical"}} value={moveItemForm.notes} onChange={e=>setMoveItemForm({...moveItemForm, notes:e.target.value})} placeholder="Leave blank to keep the supply's notes"/>
        </FF>
        <button onClick={handleMoveToItem} disabled={saving||moveItemForm.itemId.trim().length < 3} style={{ ...btnP, width:"100%", opacity:(saving||moveItemForm.itemId.trim().length < 3)?.5:1, marginTop:4 }}>
          {saving ? "Moving…" : "Move to Inventory"}
        </button>
      </Modal>

      {/* ═══ SUPPLY HISTORY MODAL ═══ */}
      <Modal open={!!showHistory} onClose={()=>setShowHistory(null)} title={`History: ${showHistory?.description||""}`}>
        {showHistory && (() => {
          const supplyLog = history.rows;
          const icons = { add_supply:"➕", edit_supply:"✏️", use_supply:"📉", restock:"📦", set_count:"🔢" };
          const labels = { add_supply:"Added", edit_supply:"Edited", use_supply:"Used", restock:"Restocked", set_count:"Counted" };
          return supplyLog.length === 0
            ? <p style={{ color:B.textLight, fontSize:14, textAlign:"center", padding:20 }}>{history.loading ? "Loading history…" : history.failed ? "History could not be loaded." : "No history yet."}</p>
            : <>
              {(history.failed || history.loading) && <p style={{ fontSize:12, color:B.textLight, margin:"0 0 8px" }}>{history.failed ? "Older history could not be loaded." : "Loading older history…"}</p>}
              <div style={{ maxHeight:400, overflowY:"auto", borderRadius:8, border:"1px solid "+B.sand }}>
                {supplyLog.map((l, i) => (
                  <div key={l._docId} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 14px", borderBottom:i<supplyLog.length-1?"1px solid "+B.sand:"none", background:i%2===0?B.white:B.warmGray }}>
                    <span style={{ fontSize:16, flexShrink:0 }}>{icons[l.action]||"📋"}</span>
                    <div style={{ flex:1, minWidth:0 }}>
                      <span style={{ fontSize:13, fontWeight:600, color:B.textDark }}>{labels[l.action]||l.action}</span>
                      {l.details?.quantityUsed != null && <span style={{ fontSize:12, color:B.red }}> −{l.details.quantityUsed}</span>}
                      {l.details?.quantityAdded != null && <span style={{ fontSize:12, color:B.teal }}> +{l.details.quantityAdded}</span>}
                      {(l.details?.purpose || l.details?.source) && <span style={{ fontSize:12, color:B.textMid }}> · {l.details.purpose||l.details.source}</span>}
                      {l.details?.newTotal != null && <span style={{ fontSize:12, color:B.textLight }}> ({l.action === 'edit_supply' ? 'count set to' : '→'} {l.details.newTotal}{l.action === 'edit_supply' ? '' : ' in stock'})</span>}
                      {l.action === 'edit_supply' && l.details?.newTotal === null && <span style={{ fontSize:12, color:B.textLight }}> (changed to not counted)</span>}
                      {l.details?.remaining != null && <span style={{ fontSize:12, color:B.textLight }}> (→ {l.details.remaining} left)</span>}
                      <span style={{ fontSize:11, color:B.textLight }}> · {l.performedByName}</span>
                    </div>
                    <span style={{ fontSize:11, color:B.textLight, flexShrink:0 }}>{l.timestamp?.split("T")[0]}</span>
                  </div>
                ))}
              </div>
            </>;
        })()}
      </Modal>

      {/* ═══ SUPPLY DETAIL MODAL ═══ */}
      <Modal open={!!showDetail} onClose={()=>setShowDetail(null)} title={showDetail?.description||""}>
        {showDetail && (() => {
          const s = showDetail;
          const isEmpty = stockLevel(s) === 'out';
          const isLow = isEmpty || stockLevel(s) === 'low';
          return (
            <>
              {detailGone && <p role="alert" style={{ background:B.redPale, borderRadius:10, padding:"10px 14px", margin:"0 0 14px", fontSize:13, color:B.red, fontWeight:600 }}>This supply is no longer in your list. It was deleted or moved to Inventory.</p>}
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:16 }}>
                <div style={{ background:B.warmGray, borderRadius:10, padding:"12px 16px" }}>
                  <div style={{ fontSize:11, fontWeight:600, color:B.textLight, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>Current Stock</div>
                  <div style={{ fontSize:22, fontWeight:700, color: isEmpty ? B.red : isLow ? "#96750E" : B.navy }}>{isCounted(s) ? s.quantity : "Not counted"}</div>
                  <div style={{ fontSize:12, color:B.textMid }}>{s.unit || "each"} · {alertText(s)}</div>
                </div>
                <div style={{ background:B.warmGray, borderRadius:10, padding:"12px 16px" }}>
                  <div style={{ fontSize:11, fontWeight:600, color:B.textLight, textTransform:"uppercase", letterSpacing:.8, fontFamily:f1, marginBottom:4 }}>Supply ID</div>
                  <div style={{ fontSize:15, fontWeight:700, color:B.navy, fontFamily:"monospace", letterSpacing:1 }}>{s.supplyId}</div>
                  {isLow && <div style={{ fontSize:11, fontWeight:700, color: isEmpty ? B.red : "#96750E", marginTop:4 }}>{isEmpty ? "OUT OF STOCK" : "LOW STOCK"}</div>}
                </div>
              </div>
              {isCounted(s) && <StockBar supply={s} />}
              <div style={{ marginTop:16, display:"flex", flexDirection:"column", gap:8 }}>
                {s.location && <div style={{ display:"flex", gap:8, fontSize:13 }}><span style={{ color:B.textLight, minWidth:80, fontFamily:f1, fontWeight:600 }}>Location</span><span style={{ color:B.textDark }}>{s.location}</span></div>}
                {s.spot && <div style={{ display:"flex", gap:8, fontSize:13 }}><span style={{ color:B.textLight, minWidth:80, fontFamily:f1, fontWeight:600 }}>Spot</span><span style={{ color:B.textDark }}>{s.spot}</span></div>}
                {s.roomName && <div style={{ display:"flex", gap:8, fontSize:13 }}><span style={{ color:B.textLight, minWidth:80, fontFamily:f1, fontWeight:600 }}>Space</span><span style={{ color:B.textDark }}>🏛️ {s.roomName}</span></div>}
                {s.ministry && <div style={{ display:"flex", gap:8, fontSize:13 }}><span style={{ color:B.textLight, minWidth:80, fontFamily:f1, fontWeight:600 }}>Ministry</span><span style={{ color:B.textDark }}>{s.ministry}</span></div>}
                {s.notes && <div style={{ display:"flex", gap:8, fontSize:13 }}><span style={{ color:B.textLight, minWidth:80, fontFamily:f1, fontWeight:600 }}>Notes</span><span style={{ color:B.textDark }}>{s.notes}</span></div>}
                {s.lastRestocked && <div style={{ display:"flex", gap:8, fontSize:13 }}><span style={{ color:B.textLight, minWidth:80, fontFamily:f1, fontWeight:600 }}>Last Restock</span><span style={{ color:B.textDark }}>{s.lastRestocked.split("T")[0]}</span></div>}
                {s.tags?.length > 0 && <div style={{ display:"flex", gap:8, fontSize:13, alignItems:"flex-start" }}><span style={{ color:B.textLight, minWidth:80, fontFamily:f1, fontWeight:600 }}>Tags</span><div style={{ display:"flex", flexWrap:"wrap", gap:4 }}>{s.tags.map(t=><span key={t} style={{ padding:"2px 8px", borderRadius:20, background:B.warmGray, fontSize:11, color:B.textMid, fontFamily:f1, fontWeight:500 }}>{t}</span>)}</div></div>}
              </div>
              {!detailGone && <div style={{ display:"flex", gap:8, marginTop:20, flexWrap:"wrap" }}>
                {supplyActions(s, () => setShowDetail(null))}
              </div>}
              {!detailGone && isAdmin && <button onClick={()=>handleDelete(s)} style={{ ...btnD, marginTop:14, padding:"8px 14px", fontSize:13, minHeight:isMobile?44:36 }}>Delete supply</button>}
            </>
          );
        })()}
      </Modal>

      {/* ═══ USE SUPPLY MODAL ═══ */}
      <Modal open={!!showUse} onClose={()=>setShowUse(null)} title={`Log Usage: ${showUse?.description||""}`}>
        <div style={{ background:B.warmGray, borderRadius:10, padding:"12px 16px", marginBottom:16, fontSize:13, color:B.textMid }}>
          Current stock: <strong>{showUse && stockText({ ...showUse, unit: showUse.unit || "each" })}</strong>
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Quantity Used"><input style={inp} type="number" min="1" max={showUse?.quantity || 999} value={useForm.qty} onChange={e=>setUseForm({...useForm, qty:e.target.value})}/></FF>
          <FF label="Purpose"><input style={inp} value={useForm.purpose} onChange={e=>setUseForm({...useForm, purpose:e.target.value})} placeholder="e.g. Sunday service"/></FF>
        </div>
        {showUse && isCounted(showUse) && Number(useForm.qty) > showUse.quantity && (
          <div style={{ background:B.redPale, borderRadius:8, padding:"8px 12px", fontSize:12, color:B.red, fontWeight:500, marginBottom:8 }}>
            This exceeds current stock ({showUse.quantity} available)
          </div>
        )}
        <button onClick={handleUse} disabled={saving||!useForm.qty||Number(useForm.qty)<=0} style={{ ...btnP, width:"100%", opacity:(saving||!useForm.qty||Number(useForm.qty)<=0)?.5:1, marginTop:4 }}>
          {saving ? "Logging..." : "Log Usage"}
        </button>
      </Modal>

      {/* ═══ RESTOCK MODAL ═══ */}
      <Modal open={!!showRestock} onClose={()=>setShowRestock(null)} title={`Restock: ${showRestock?.description||""}`}>
        <div style={{ background:B.warmGray, borderRadius:10, padding:"12px 16px", marginBottom:16, fontSize:13, color:B.textMid }}>
          Current stock: <strong>{showRestock && stockText({ ...showRestock, unit: showRestock.unit || "each" })}</strong>{showRestock && ` · ${alertText(showRestock)}`}
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label="Quantity to Add"><input style={inp} type="number" min="1" value={restockForm.qty} onChange={e=>setRestockForm({...restockForm, qty:e.target.value})} placeholder="How many?"/></FF>
          <FF label="Source"><input style={inp} value={restockForm.source} onChange={e=>setRestockForm({...restockForm, source:e.target.value})} placeholder="e.g. Amazon, Walmart"/></FF>
        </div>
        <button onClick={handleRestock} disabled={saving||!restockForm.qty||Number(restockForm.qty)<=0} style={{ ...btnP, width:"100%", opacity:(saving||!restockForm.qty)?.5:1, marginTop:4 }}>
          {saving ? "Restocking..." : "Restock Supply"}
        </button>
      </Modal>

      {/* ═══ SET COUNT MODAL ═══ */}
      <Modal open={!!showCount} onClose={()=>setShowCount(null)} title={`Set Count: ${showCount?.description||""}`}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <FF label={`How many are there? (${showCount?.unit || "each"})`}><input style={inp} type="number" min="0" value={countForm.quantity} onChange={e=>setCountForm({...countForm, quantity:e.target.value})}/></FF>
          <FF label="Alert at or below (optional)"><input style={inp} type="number" min="0" placeholder="No alert" value={countForm.minQuantity} onChange={e=>setCountForm({...countForm, minQuantity:e.target.value})}/></FF>
        </div>
        <button onClick={handleSetCount} disabled={saving||countForm.quantity===""} style={{ ...btnP, width:"100%", opacity:(saving||countForm.quantity==="")?.5:1, marginTop:4 }}>
          {saving ? "Saving..." : "Save Count"}
        </button>
      </Modal>
      <ConfirmHost />
    </div>
  );
}
