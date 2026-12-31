import { useState, useMemo, useContext, useEffect } from 'react';
import { B, f1, f2, inp, btnP, btnS } from '../../components/brand/tokens.js';
import { Modal } from '../../components/primitives/Modal.jsx';
import { FF } from '../../components/primitives/FF.jsx';
import { Stat } from '../../components/primitives/Stat.jsx';
import { useConfirm } from '../../components/primitives/ConfirmDialog.jsx';
import { EmojiIcon } from '../../components/primitives/EmojiIcon.jsx';
import { MobileCtx } from '../../hooks/useMobile.js';
import { localDateStr } from '../../utils/date.js';
import { csvCell } from '../../utils/csv.js';
import { followLocation } from '../../lib/settingsLists.js';
import { itemStock, stockBadge, stockBreakdown } from '../../lib/itemStock.js';

const CONDITIONS = ['Good', 'Fair', 'Poor', 'Damaged'];

const ACTION_LABELS = {
  add_item: 'Added to inventory',
  check_out: 'Checked out',
  return: 'Returned',
  change_due: 'Due date changed',
  mark_repair: 'Sent for repair',
  mark_repaired: 'Repaired, returned to stock',
  dispose: 'Disposed',
  restore_item: 'Restored',
  add_ticket: 'Maintenance ticket created',
  add_supply: 'Supply added',
  use_supply: 'Supply used',
  restock: 'Supply restocked',
};

export function AccountabilityPage({ store, userProfile }) {
  const isMobile = useContext(MobileCtx);
  const { items, activityLog, audits, addAudit, settings } = store;

  const churchId = userProfile?.churchId;
  const auditProgressKey = churchId ? `audit_progress_${churchId}` : null;

  // Audit flow
  const [auditStep, setAuditStep] = useState('list'); // list | setup | scanning
  const [newLocation, setNewLocation] = useState(''); // the setup form's choice; an unfinished audit keeps its own
  const [savedLocation, setAuditLocation] = useState(() => {
    if (!churchId) return '';
    try { return localStorage.getItem(`audit_location_${churchId}`) || ''; } catch { return ''; }
  });
  const [auditProgress, setAuditProgress] = useState(() => {
    if (!churchId) return {};
    try { const s = localStorage.getItem(`audit_progress_${churchId}`); return s ? JSON.parse(s) : {}; } catch { return {}; }
  });
  const [auditedIds, setAuditedIds] = useState([]); // the items the open audit started with
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(null);

  // Modals
  const [viewingAudit, setViewingAudit] = useState(null);
  const [showChain, setShowChain] = useState(false);
  const [chainSearch, setChainSearch] = useState('');
  const [chainItem, setChainItem] = useState(null);
  // Post-save success modal — holds the audit doc the user just saved so the
  // "View Audit" action can open the detail modal with the same data.
  const [auditSuccess, setAuditSuccess] = useState(null);

  function showFlash(msg, isError = false) { setFlash({ text: msg, isError }); setTimeout(() => setFlash(null), 5000); }

  useEffect(() => {
    if (!auditProgressKey) return;
    if (Object.keys(auditProgress).length === 0) {
      localStorage.removeItem(auditProgressKey);
      localStorage.removeItem(`audit_location_${churchId}`);
    } else {
      localStorage.setItem(auditProgressKey, JSON.stringify(auditProgress));
      if (savedLocation) localStorage.setItem(`audit_location_${churchId}`, savedLocation);
    }
  }, [auditProgress, auditProgressKey, savedLocation, churchId]);

  function resetAudit() {
    setAuditStep('list');
    setAuditLocation('');
    setAuditProgress({});
  }

  const { confirm, ConfirmHost } = useConfirm();
  const isAdmin = userProfile?.role === 'admin';
  const isManager = userProfile?.role === 'manager';
  const canRunAudit = isAdmin || isManager;
  const locations = useMemo(() => settings?.locations || [], [settings]);
  const activeItems = useMemo(() => (items || []).filter(i => i.status !== 'Disposed'), [items]);

  // The location may have been renamed since the audit started, here or on another device.
  const auditLocation = useMemo(
    () => followLocation(savedLocation, locations, activeItems, [...auditedIds, ...Object.keys(auditProgress)]),
    [savedLocation, locations, activeItems, auditedIds, auditProgress],
  );
  const auditItems = useMemo(() => {
    if (!auditLocation) return [];
    return activeItems.filter(i => i.location === auditLocation);
  }, [auditLocation, activeItems]);
  const setupCount = activeItems.filter(i => i.location === newLocation).length;

  // Marks are saved on this device, so an audit left half done can be picked up again.
  const reviewed = auditItems.filter(i => auditProgress[i._docId]?.result).length;
  const unfinished = canRunAudit && auditStep !== 'scanning' && !!auditLocation && Object.keys(auditProgress).length > 0;
  function beginAudit() {
    setAuditLocation(newLocation);
    setAuditProgress({});
    setAuditedIds(activeItems.filter(i => i.location === newLocation).map(i => i._docId));
    setAuditStep('scanning');
  }
  function resumeAudit() {
    setAuditedIds(auditItems.map(i => i._docId));
    setAuditStep('scanning');
  }
  async function discardAudit() {
    if (await confirm({ title: 'Discard this audit?', message: `The ${reviewed} item${reviewed === 1 ? '' : 's'} already reviewed in "${auditLocation}" will be cleared.`, confirmLabel: 'Discard', danger: true })) resetAudit();
  }

  // Stats
  const completedAudits = useMemo(() =>
    (audits || []).filter(a => a.status === 'Complete').sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || '')),
    [audits]
  );
  const lastAudit = completedAudits[0];
  const totalDiscrepancies = completedAudits.reduce((s, a) => s + (a.discrepancyCount || 0), 0);
  const totalItemsChecked = completedAudits.reduce((s, a) => s + (a.itemsChecked || 0), 0);

  function markItem(docId, result) {
    setAuditProgress(p => ({ ...p, [docId]: { condition: 'Good', notes: '', ...(p[docId] || {}), result } }));
  }

  function updateItemProgress(docId, field, value) {
    setAuditProgress(p => ({ ...p, [docId]: { ...(p[docId] || { result: null }), [field]: value } }));
  }

  async function completeAudit() {
    setSaving(true);
    const now = new Date().toISOString();
    const auditItemsData = auditItems.map(item => {
      const prog = auditProgress[item._docId] || {};
      return {
        docId: item._docId,
        itemId: item.itemId,
        description: item.description,
        currentStatus: stockBadge(item).label,
        quantity: itemStock(item).quantity,
        expectedOnShelf: itemStock(item).free,
        location: item.location,
        auditResult: prog.result || 'not_checked',
        condition: prog.condition || '',
        notes: prog.notes || '',
      };
    });
    const discrepancies = auditItemsData.filter(i => i.auditResult === 'missing' || i.auditResult === 'issue');
    const savedAudit = {
      location: auditLocation,
      status: 'Complete',
      startedAt: now,
      completedAt: now,
      itemsChecked: auditItems.length,
      discrepancyCount: discrepancies.length,
      items: auditItemsData,
      discrepancies,
      conductedByName: userProfile.name,
    };
    const ok = await addAudit(savedAudit, userProfile.id, userProfile.name);
    setSaving(false);
    if (!ok) return; // the store already said why; keep the marks
    resetAudit();
    setAuditSuccess(savedAudit);
  }

  function exportInsuranceCSV() {
    const rows = [['Item ID', 'Description', 'Quantity', 'Status', 'Location', 'Spot', 'Ministry', 'Condition', 'Purchase Date', 'Purchase Price (all units)', 'Estimated Value (all units)', 'Warranty Expiry', 'Tags'].join(',')];
    activeItems.forEach(item => {
      rows.push([
        item.itemId, item.description, itemStock(item).quantity, stockBadge(item).label, item.location, item.spot, item.ministry, item.condition,
        item.purchaseDate, item.purchasePrice, item.estimatedValue, item.warrantyExpiry, (item.tags || []).join(', '),
      ].map(csvCell).join(','));
    });
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `insurance-inventory-${localDateStr(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const chainResults = useMemo(() => {
    if (!chainSearch.trim() || chainItem) return [];
    const q = chainSearch.toLowerCase();
    return activeItems.filter(i =>
      (i.itemId || '').toLowerCase().includes(q) || (i.description || '').toLowerCase().includes(q)
    ).slice(0, 10);
  }, [chainSearch, chainItem, activeItems]);

  const chainHistory = useMemo(() => {
    if (!chainItem) return [];
    return (activityLog || [])
      .filter(log => log.itemId === chainItem.itemId || log.itemId === chainItem._docId)
      .sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
  }, [chainItem, activityLog]);

  function formatDate(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  // A due date is a plain day; read as UTC it would show the day before.
  // A cleared due date is logged as the words "No due date".
  const formatDue = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `Due ${formatDate(`${d}T00:00:00`)}` : d);
  function formatDateTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  /* ── SCANNING VIEW ── */
  if (auditStep === 'scanning') {
    return (
      <div>
        <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:20, flexWrap:'wrap' }}>
          <button onClick={() => setAuditStep('list')} style={{ ...btnS, padding:'8px 14px', fontSize:13 }}>← Back</button>
          <div style={{ flex:1 }}>
            <h2 style={{ margin:0, fontFamily:f1, fontSize:20, color:B.navy }}>Audit: {auditLocation}</h2>
            <p style={{ margin:'4px 0 0', color:B.textLight, fontSize:13 }}>{reviewed} of {auditItems.length} items reviewed</p>
          </div>
          <button onClick={completeAudit} disabled={saving} style={{ ...btnP, padding:'10px 18px' }}>
            {saving ? 'Saving...' : 'Complete Audit'}
          </button>
        </div>

        {/* Progress bar */}
        <div style={{ background:B.sand, borderRadius:99, height:8, marginBottom:24, overflow:'hidden' }}>
          <div style={{ height:'100%', borderRadius:99, background:B.teal, transition:'width 0.3s ease-out',
            width: `${auditItems.length ? (reviewed / auditItems.length) * 100 : 0}%` }} />
        </div>

        {auditItems.length === 0 && (
          <div style={{ textAlign:'center', padding:'40px 20px', color:B.textLight }}>
            <EmojiIcon emoji="📦" decorative style={{ fontSize:40, marginBottom:12, display:'block' }} />
            <p style={{ fontFamily:f1 }}>No items assigned to this location.</p>
          </div>
        )}

        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
          {auditItems.map(item => {
            const prog = auditProgress[item._docId] || {};
            const result = prog.result;
            const colors = {
              present: { bg: B.tealPale, border: B.teal },
              missing:  { bg: B.redPale,  border: B.red   },
              issue:    { bg: '#FEF3C7',  border: '#F59E0B' },
            };
            const c = colors[result] || { bg: B.white, border: B.sand };
            return (
              <div key={item._docId} style={{ background:c.bg, border:`1px solid ${c.border}`, borderRadius:12, padding:'14px 16px', transition:'all 0.2s' }}>
                <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontFamily:f1, fontWeight:600, fontSize:14, color:B.navy }}>{item.description}</div>
                    <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>{item.itemId} · {stockBadge(item).label}</div>
                    {itemStock(item).quantity > 1 && <div style={{ fontSize:13, color:B.textDark, marginTop:4 }}><strong>{itemStock(item).free} should be here</strong> of {itemStock(item).quantity} ({stockBreakdown(item)})</div>}
                  </div>
                  <div style={{ display:'flex', gap:6, flexShrink:0, flexWrap:'wrap' }}>
                    {[
                      { val:'present', label:'✓ Present', active: B.teal,   activeTxt: B.white,    inactive: B.teal,   border: B.teal    },
                      { val:'issue',   label:'⚠ Issue',   active:'#F59E0B', activeTxt: B.white,    inactive:'#B45309', border:'#F59E0B'  },
                      { val:'missing', label:'✗ Missing', active: B.red,    activeTxt: B.white,    inactive: B.red,    border: B.red     },
                    ].map(btn => (
                      <button key={btn.val} onClick={() => markItem(item._docId, btn.val)}
                        style={{ padding:'6px 12px', borderRadius:8, border:`1.5px solid ${btn.border}`, fontSize:12, fontWeight:600, cursor:'pointer', fontFamily:f1,
                          background: result === btn.val ? btn.active : 'transparent',
                          color:       result === btn.val ? btn.activeTxt : btn.inactive }}>
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>
                {result === 'issue' && (
                  <div style={{ marginTop:12, display:'flex', gap:10, flexWrap:'wrap' }}>
                    <select value={prog.condition || 'Good'} onChange={e => updateItemProgress(item._docId, 'condition', e.target.value)}
                      style={{ ...inp, width:'auto', flex:'0 0 auto', padding:'6px 10px', fontSize:13 }}>
                      {CONDITIONS.map(c => <option key={c}>{c}</option>)}
                    </select>
                    <input value={prog.notes || ''} onChange={e => updateItemProgress(item._docId, 'notes', e.target.value)}
                      style={{ ...inp, flex:1, minWidth:160, padding:'6px 10px', fontSize:13 }}
                      placeholder="Describe the issue..." />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop:24, textAlign:'center' }}>
          <button onClick={completeAudit} disabled={saving} style={{ ...btnP, padding:'12px 28px' }}>
            {saving ? 'Saving...' : `Complete Audit (${auditItems.length - reviewed} unchecked)`}
          </button>
        </div>
      </div>
    );
  }

  /* ── MAIN LIST VIEW ── */
  const sortedAudits = [...(audits || [])].sort((a, b) =>
    (b.completedAt || b.startedAt || '').localeCompare(a.completedAt || a.startedAt || '')
  );

  return (
    <div style={{ fontFamily:f2 }}>
      {flash && (
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', background:flash.isError?'#FEE8E8':B.tealPale, border:`1px solid ${flash.isError?'#FECACA':B.teal}`, borderRadius:10, padding:'10px 16px', marginBottom:16, color:flash.isError?B.red:B.teal, fontWeight:600, fontSize:13, fontFamily:f1 }}>
          <span>{flash.text}</span>
          <button onClick={()=>setFlash(null)} style={{ border:'none', background:'none', cursor:'pointer', color:'inherit', fontSize:16, lineHeight:1, marginLeft:8, padding:'0 2px', fontWeight:700 }}>&times;</button>
        </div>
      )}

      {/* Stats */}
      <div style={{ display:'flex', gap:12, flexWrap:'wrap', marginBottom:24 }}>
        <Stat label="Audits Done"    value={completedAudits.length}  icon="📋" />
        <Stat label="Last Audit"     value={formatDate(lastAudit?.completedAt)} icon="🗓" />
        <Stat label="Items Checked"  value={totalItemsChecked}        icon="✅" />
        <Stat label="Discrepancies"  value={totalDiscrepancies}       icon="⚠️" color={totalDiscrepancies > 0 ? B.red : B.navy} />
      </div>

      {/* Action buttons */}
      <div style={{ display:'flex', gap:10, marginBottom:28, flexWrap:'wrap' }}>
        {canRunAudit && (
          <button onClick={() => { setNewLocation(''); setAuditStep('setup'); }} style={{ ...btnP, display:'flex', alignItems:'center', gap:8 }}>
            <EmojiIcon emoji="📋" decorative /> Start New Audit
          </button>
        )}
        <button onClick={() => { setShowChain(true); setChainSearch(''); setChainItem(null); }}
          style={{ ...btnS, display:'flex', alignItems:'center', gap:8 }}>
          <EmojiIcon emoji="🔗" decorative /> Chain of Custody
        </button>
        {isAdmin && (
          <button onClick={exportInsuranceCSV} style={{ ...btnS, display:'flex', alignItems:'center', gap:8 }}>
            <EmojiIcon emoji="📄" decorative /> Insurance Export
          </button>
        )}
      </div>

      {unfinished && (
        <div style={{ background:B.goldLight, border:'1px solid '+B.gold, borderRadius:12, padding:'14px 18px', marginBottom:24, display:'flex', alignItems:'center', gap:12, flexWrap:'wrap' }}>
          <div style={{ flex:'1 1 200px', fontSize:14, color:B.navy }}><strong>Unfinished audit: {auditLocation}</strong><div style={{ fontSize:13, color:B.textMid }}>{reviewed} of {auditItems.length} items reviewed on this device</div></div>
          <button onClick={resumeAudit} style={{ ...btnP, padding:'8px 16px', fontSize:13 }}>Resume</button>
          <button onClick={discardAudit} style={{ ...btnS, padding:'8px 16px', fontSize:13 }}>Discard</button>
        </div>
      )}

      {/* Audit history */}
      <h3 style={{ margin:'0 0 12px', fontFamily:f1, fontSize:17, color:B.navy }}>Audit History</h3>

      {sortedAudits.length === 0 ? (
        <div style={{ background:B.white, borderRadius:14, padding:'40px 24px', textAlign:'center', border:'1px solid '+B.sand }}>
          <EmojiIcon emoji="📋" decorative style={{ fontSize:48, marginBottom:12, display:'block' }} />
          <p style={{ fontFamily:f1, fontWeight:600, color:B.navy, margin:'0 0 8px' }}>No audits yet</p>
          <p style={{ color:B.textLight, fontSize:13, margin:0 }}>Start a physical audit to confirm items are where they should be.</p>
        </div>
      ) : (
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          {sortedAudits.map(audit => (
            <div key={audit._docId} onClick={() => setViewingAudit(audit)}
              style={{ background:B.white, border:'1px solid '+B.sand, borderRadius:12, padding:'14px 18px', cursor:'pointer',
                display:'flex', alignItems:'center', gap:16, flexWrap:'wrap' }}
              onMouseEnter={e => e.currentTarget.style.background = B.cream}
              onMouseLeave={e => e.currentTarget.style.background = B.white}>
              <div style={{ flex:1 }}>
                <div style={{ fontFamily:f1, fontWeight:600, fontSize:14, color:B.navy }}>{audit.location}</div>
                <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>
                  {formatDateTime(audit.completedAt || audit.startedAt)} · {audit.conductedByName}
                </div>
              </div>
              <div style={{ display:'flex', gap:16, fontSize:13, flexShrink:0 }}>
                <span style={{ color:B.textLight }}>{audit.itemsChecked || 0} items</span>
                {(audit.discrepancyCount || 0) > 0
                  ? <span style={{ color:B.red, fontWeight:600 }}>⚠ {audit.discrepancyCount} issue{audit.discrepancyCount !== 1 ? 's' : ''}</span>
                  : <span style={{ color:B.teal, fontWeight:600 }}>✓ All clear</span>}
              </div>
              <span style={{ color:B.textLight, fontSize:18 }}>›</span>
            </div>
          ))}
        </div>
      )}

      {/* Setup modal */}
      <Modal open={auditStep === 'setup'} onClose={() => setAuditStep('list')} title="Start New Audit">
        <FF label="Location to Audit">
          <select value={newLocation} onChange={e => setNewLocation(e.target.value)} style={inp}>
            <option value="">Select a location...</option>
            {locations.map(l => <option key={l}>{l}</option>)}
          </select>
        </FF>
        {newLocation && (
          <p style={{ color:B.textLight, fontSize:13, margin:'4px 0 16px' }}>
            {setupCount} item{setupCount !== 1 ? 's' : ''} expected at this location
          </p>
        )}
        {unfinished && <p style={{ color:'#96750E', fontSize:13, fontWeight:600, margin:'0 0 16px' }}>Beginning a new audit clears the unfinished one for {auditLocation}. Close this and choose Resume to keep it.</p>}
        <button onClick={beginAudit}
          disabled={!newLocation} style={{ ...btnP, width:'100%', opacity:newLocation ? 1 : 0.5 }}>
          Begin Audit
        </button>
      </Modal>

      {/* Audit detail modal */}
      <Modal open={!!viewingAudit} onClose={() => setViewingAudit(null)}
        title={viewingAudit ? `Audit: ${viewingAudit.location}` : ''} wide>
        {viewingAudit && (
          <div>
            <div style={{ display:'flex', gap:20, marginBottom:20, fontSize:13, color:B.textLight, flexWrap:'wrap' }}>
              <span><EmojiIcon emoji="📅" label="Date" /> {formatDateTime(viewingAudit.completedAt)}</span>
              <span><EmojiIcon emoji="👤" label="Conducted by" /> {viewingAudit.conductedByName}</span>
              <span><EmojiIcon emoji="📦" label="Items checked" /> {viewingAudit.itemsChecked} items</span>
              {(viewingAudit.discrepancyCount || 0) > 0 &&
                <span style={{ color:B.red, fontWeight:600 }}>⚠ {viewingAudit.discrepancyCount} discrepanc{viewingAudit.discrepancyCount === 1 ? 'y' : 'ies'}</span>}
            </div>

            {viewingAudit.discrepancies?.length > 0 && (
              <div style={{ background:B.redPale, border:`1px solid ${B.red}`, borderRadius:10, padding:'14px 16px', marginBottom:20 }}>
                <div style={{ fontFamily:f1, fontWeight:600, color:B.red, marginBottom:10 }}>Discrepancies</div>
                {viewingAudit.discrepancies.map((d, i) => (
                  <div key={i} style={{ fontSize:13, padding:'8px 0', borderTop: i > 0 ? '1px solid rgba(220,53,69,0.15)' : 'none' }}>
                    <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                      <span style={{ fontWeight:600, color:B.textDark }}>{d.description}</span>
                      <span style={{ color:B.textLight, fontSize:11 }}>{d.itemId}</span>
                      <span style={{ padding:'2px 8px', borderRadius:99, fontSize:11, fontWeight:600, color:B.white,
                        background: d.auditResult === 'missing' ? B.red : '#F59E0B' }}>
                        {d.auditResult === 'missing' ? 'Missing' : 'Condition Issue'}
                      </span>
                      {d.condition && d.condition !== 'Good' && <span style={{ color:B.textLight }}>· {d.condition}</span>}
                    </div>
                    {d.notes && <div style={{ color:B.textLight, marginTop:4, paddingLeft:4 }}>{d.notes}</div>}
                  </div>
                ))}
              </div>
            )}

            <div style={{ fontFamily:f1, fontWeight:600, fontSize:14, color:B.navy, marginBottom:10 }}>All Items</div>
            <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
              {(viewingAudit.items || []).map((item, i) => {
                const bg = item.auditResult === 'present' ? B.tealPale : item.auditResult === 'missing' ? B.redPale : item.auditResult === 'issue' ? '#FEF3C7' : B.white;
                const icon = item.auditResult === 'present' ? '✅' : item.auditResult === 'missing' ? '❌' : item.auditResult === 'issue' ? '⚠️' : '⬜';
                return (
                  <div key={i} style={{ display:'flex', alignItems:'center', gap:12, padding:'8px 12px', background:bg, borderRadius:8, fontSize:13 }}>
                    <span>{icon}</span>
                    <span style={{ flex:1, color:B.textDark }}>{item.description}{item.quantity > 1 && ` (${item.expectedOnShelf} of ${item.quantity} should be here)`}</span>
                    <span style={{ color:B.textLight, fontSize:11 }}>{item.itemId}</span>
                    {item.notes && <span style={{ color:B.textLight, fontStyle:'italic', fontSize:12 }}>{item.notes}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Modal>

      {/* Post-save success modal */}
      <Modal open={!!auditSuccess} onClose={() => setAuditSuccess(null)} title="Audit saved">
        {auditSuccess && (
          <div>
            <div style={{ textAlign:'center', padding:'8px 0 18px' }}>
              <div style={{ fontSize:48, marginBottom:8 }} aria-hidden="true">✅</div>
              <div style={{ fontFamily:f1, fontWeight:700, fontSize:18, color:B.navy, marginBottom:6 }}>Audit saved</div>
              <div style={{ color:B.textMid, fontSize:14 }}>
                <strong>{auditSuccess.location}</strong> — {auditSuccess.itemsChecked} item{auditSuccess.itemsChecked !== 1 ? 's' : ''} checked
              </div>
              <div style={{ color: auditSuccess.discrepancyCount > 0 ? B.red : B.teal, fontFamily:f1, fontWeight:600, marginTop:6 }}>
                {auditSuccess.discrepancyCount > 0
                  ? `⚠ ${auditSuccess.discrepancyCount} discrepanc${auditSuccess.discrepancyCount === 1 ? 'y' : 'ies'} found`
                  : '✓ All clear'}
              </div>
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              <button onClick={() => { setViewingAudit(auditSuccess); setAuditSuccess(null); }} style={{ ...btnP, width:'100%' }}>
                View this audit
              </button>
              {canRunAudit && (
                <button onClick={() => { setAuditSuccess(null); setNewLocation(''); setAuditStep('setup'); }} style={{ ...btnS, width:'100%' }}>
                  Start another audit
                </button>
              )}
              {isAdmin && (
                <button onClick={() => { exportInsuranceCSV(); setAuditSuccess(null); }} style={{ ...btnS, width:'100%' }}>
                  Insurance export
                </button>
              )}
              <button onClick={() => setAuditSuccess(null)} style={{ border:'none', background:'none', color:B.textLight, cursor:'pointer', fontSize:13, padding:'6px 0', marginTop:4 }}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Chain of custody modal */}
      <Modal open={showChain} onClose={() => { setShowChain(false); setChainItem(null); setChainSearch(''); }}
        title="Chain of Custody" wide>
        <FF label="Search Item">
          <input style={inp} value={chainSearch}
            onChange={e => { setChainSearch(e.target.value); setChainItem(null); }}
            placeholder="Type item ID or name..." autoFocus />
        </FF>

        {/* Search results dropdown */}
        {chainSearch && !chainItem && chainResults.length > 0 && (
          <div style={{ border:'1px solid '+B.sand, borderRadius:10, overflow:'hidden', marginBottom:16 }}>
            {chainResults.map(item => (
              <div key={item._docId} onClick={() => { setChainItem(item); setChainSearch(item.description); }}
                style={{ padding:'10px 16px', cursor:'pointer', borderTop:'1px solid '+B.sand, background:B.white, fontSize:13 }}
                onMouseEnter={e => e.currentTarget.style.background = B.cream}
                onMouseLeave={e => e.currentTarget.style.background = B.white}>
                <span style={{ fontWeight:600, color:B.navy }}>{item.description}</span>
                <span style={{ color:B.textLight, marginLeft:8 }}>{item.itemId}</span>
              </div>
            ))}
          </div>
        )}
        {chainSearch && !chainItem && chainResults.length === 0 && (
          <p style={{ color:B.textLight, fontSize:13, margin:'0 0 16px' }}>No items found.</p>
        )}

        {chainItem && (
          <div>
            <div style={{ background:B.tealPale, borderRadius:10, padding:'10px 14px', marginBottom:20, display:'flex', alignItems:'center', gap:10 }}>
              <div>
                <div style={{ fontFamily:f1, fontWeight:600, color:B.teal, fontSize:14 }}>{chainItem.description}</div>
                <div style={{ color:B.textLight, fontSize:12, marginTop:2 }}>{chainItem.itemId} · {stockBadge(chainItem).label} · {chainItem.location}</div>
              </div>
              <button onClick={() => { setChainItem(null); setChainSearch(''); }}
                style={{ marginLeft:'auto', background:'none', border:'none', color:B.textLight, cursor:'pointer', fontSize:18 }}>&times;</button>
            </div>

            {chainHistory.length === 0 ? (
              // Zero-activity items still get a timeline row so they don't disappear
              // silently — surfaces "we own this, but nothing's been recorded about
              // where it's been" rather than an empty pane.
              <div style={{ position:'relative' }}>
                <div style={{ position:'absolute', left: isMobile ? 8 : 15, top:0, bottom:0, width:2, background:B.sand }} />
                <div style={{ display:'flex', gap: isMobile ? 10 : 16, marginBottom:16, paddingLeft: isMobile ? 4 : 8 }}>
                  <div style={{ width:16, height:16, borderRadius:'50%', background:B.sand, border:'2px solid '+B.white, flexShrink:0, marginTop:3, position:'relative', zIndex:1 }} />
                  <div>
                    <div style={{ fontFamily:f1, fontWeight:600, fontSize:13, color:B.textMid }}>
                      Unknown Location
                    </div>
                    <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>
                      No activity has been recorded for this item. Its provenance is unknown until the next checkout, audit, or repair.
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ position:'relative' }}>
                <div style={{ position:'absolute', left: isMobile ? 8 : 15, top:0, bottom:0, width:2, background:B.sand }} />
                {chainHistory.map((log, i) => (
                  <div key={i} style={{ display:'flex', gap: isMobile ? 10 : 16, marginBottom:16, paddingLeft: isMobile ? 4 : 8 }}>
                    <div style={{ width:16, height:16, borderRadius:'50%', background:B.teal, border:'2px solid '+B.white, flexShrink:0, marginTop:3, position:'relative', zIndex:1 }} />
                    <div>
                      <div style={{ fontFamily:f1, fontWeight:600, fontSize:13, color:B.navy }}>
                        {ACTION_LABELS[log.action] || log.action}
                      </div>
                      <div style={{ fontSize:12, color:B.textLight }}>{formatDateTime(log.timestamp)} · {log.performedByName}</div>
                      {log.details?.person && (
                        <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>
                          → {log.details.person}{log.details.qty > 1 ? ` × ${log.details.qty}` : ''}{log.details.ministry ? ` (${log.details.ministry})` : ''}
                          {log.details.expectedReturn ? ` · ${formatDue(log.details.expectedReturn)}` : ''}
                        </div>
                      )}
                      {log.details?.returnedBy && <div style={{ fontSize:12, color:B.textLight, marginTop:2 }}>← {log.details.returnedBy}{log.details.qty > 1 ? ` × ${log.details.qty}` : ''}{log.details.damaged ? ` (${log.details.damaged} damaged)` : ''}</div>}
                      {log.details?.condition && <div style={{ fontSize:12, color:B.textLight }}>Condition: {log.details.condition}</div>}
                      {log.details?.reason && <div style={{ fontSize:12, color:B.textLight }}>Reason: {log.details.reason}</div>}
                      {log.details?.notes && <div style={{ fontSize:12, color:B.textLight, fontStyle:'italic' }}>{log.details.notes}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
      <ConfirmHost />
    </div>
  );
}
