import { useState } from 'react';
import { B, f1, inp, btnP, btnS } from './brand/tokens.js';
import { Modal } from './primitives/Modal.jsx';
import { FF } from './primitives/FF.jsx';
import { itemStock, wholeUnits } from '../lib/itemStock.js';

// COH-020 Batch C — who has an item, and the dialogs that act on one loan or on the repair pile.
// Each dialog is mounted when it opens, so its form always starts fresh.
// `item` is the live record; the store checks the numbers again when it saves. While saving,
// a dialog holds still, or its own change would show as "already returned" before it closes.
function useSaving(live) {
  const [held, setHeld] = useState(null);
  return { item: held || live, saving: !!held, hold: () => setHeld(live), release: () => setHeld(null) };
}

const box = { background:B.warmGray, borderRadius:10, padding:"12px 16px", marginBottom:16, fontSize:13, color:B.textMid };
const small = { ...btnS, padding:"6px 12px", fontSize:12 };

export function QtyField({ label = "How many?", value, onChange, max, hint, ...rest }) {
  return (
    <FF label={label}>
      <input style={inp} type="number" inputMode="numeric" min="1" max={max} step="1" value={value} onChange={e => onChange(e.target.value)} {...rest} />
      {hint && <div style={{ fontSize:12, color:B.textLight, marginTop:4 }}>{hint}</div>}
    </FF>
  );
}

export function loanText(loan, today) {
  return [
    loan.date && `since ${loan.date}`,
    loan.returnDate ? `due ${loan.returnDate}` : 'no due date',
    loan.returnDate && loan.returnDate < today && 'OVERDUE',
    loan.purpose,
  ].filter(Boolean).join(' · ');
}

/** One line per borrower, each with its own buttons. */
export function LoanList({ item, today, onReturn, onChangeDue }) {
  const { loans, quantity } = itemStock(item);
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
      {loans.map(loan => {
        const overdue = loan.returnDate && loan.returnDate < today;
        return (
          <div key={loan.id} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap", padding:"10px 14px", borderRadius:10, background:overdue ? B.redPale : B.goldLight }}>
            <div style={{ minWidth:0, flex:"1 1 160px" }}>
              <div style={{ fontSize:14, fontWeight:600, color:B.navy, overflowWrap:"anywhere" }}>{loan.person || "Unknown"}{quantity > 1 && ` has ${loan.qty}`}</div>
              <div style={{ fontSize:12, color:overdue ? B.red : B.textMid, overflowWrap:"anywhere" }}>{loanText(loan, today)}</div>
            </div>
            <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
              {onChangeDue && <button type="button" aria-label={`Change due date for ${loan.person}`} onClick={() => onChangeDue(loan)} style={small}>Change due date</button>}
              <button type="button" aria-label={`Return from ${loan.person}`} onClick={() => onReturn(loan)} style={{ ...btnP, padding:"6px 14px", fontSize:12, background:B.gold }}>Return</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** `onSave(data)` resolves true once saved; the store has shown why when it does not. */
export function ReturnDialog({ item: live, loanId, today, onClose, onSave }) {
  const { item, saving, hold, release } = useSaving(live);
  const { loans, quantity, repairQty } = itemStock(item);
  const [chosen, setChosen] = useState(loanId || (loans.length === 1 ? loans[0].id : null));
  const loan = loans.find(l => l.id === chosen);
  const single = quantity === 1;
  const [typedQty, setQty] = useState(null); // null = all of it, following the live loan
  const [damaged, setDamaged] = useState("0");
  const [condition, setCondition] = useState(single || !item.condition || item.condition === 'Damaged' || item.condition === 'New' ? 'Good' : item.condition);
  const title = `Return: ${item.description || ""}`;

  if (!loan) {
    return (
      <Modal open onClose={onClose} title={title}>
        {loans.length === 0 || chosen
          ? <p style={{ fontSize:14, color:B.textMid, margin:0 }}>This has already been returned.</p>
          : <><p style={{ fontSize:13, color:B.textMid, margin:"0 0 12px" }}>Who is returning theirs?</p>
              <LoanList item={item} today={today} onReturn={l => setChosen(l.id)} /></>}
      </Modal>
    );
  }

  const qty = single ? 1 : wholeUnits(typedQty ?? loan.qty);
  const bad = single ? 0 : damaged.trim() === "" ? 0 : Number(damaged);
  const problem = !qty ? "Enter how many came back."
    : qty > loan.qty ? `${loan.person || "This person"} has ${loan.qty}.`
    : !Number.isInteger(bad) || bad < 0 ? "Enter how many are damaged, or 0."
    : bad > qty ? "More are damaged than came back." : "";
  // Every unit is on the shelf again, so the record's one condition can be updated.
  const allBack = loans.length === 1 && qty === loan.qty && !repairQty && !bad;
  const toRepair = single ? (condition === 'Damaged' ? 1 : 0) : bad;

  async function save() {
    hold();
    const ok = await onSave({
      loanId: loan.id, qty,
      ...(single ? { condition } : { damaged: bad, ...(allBack && { condition }) }),
    }, { qty, toRepair, single });
    if (!ok) release();
  }

  return (
    <Modal open onClose={onClose} title={title}>
      <div style={box}>Checked out to <strong>{loan.person}</strong>{!single && ` (${loan.qty})`} {loan.date && `on ${loan.date}`}</div>
      {!single && (
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, alignItems:"end" }}>
          <QtyField label="How many came back?" value={typedQty ?? String(loan.qty)} onChange={setQty} max={loan.qty} />
          <FF label="How many are damaged?"><input style={inp} type="number" inputMode="numeric" min="0" max={qty || undefined} step="1" value={damaged} onChange={e => setDamaged(e.target.value)} /></FF>
        </div>
      )}
      {(single || allBack) && (
        <FF label={single ? "Condition on Return" : `Condition of all ${quantity}`}><select style={inp} value={condition} onChange={e => setCondition(e.target.value)}>
          <option value="Good">Good — No issues</option>
          <option value="Fair">Fair — Minor wear</option>
          <option value="Poor">Poor — Needs attention</option>
          {single && <option value="Damaged">Damaged — Needs repair</option>}
        </select></FF>
      )}
      {toRepair > 0 && <p style={{ fontSize:12, color:B.textMid, margin:"0 0 14px" }}>{single ? "This item will move to Under Repair instead of Available." : `Damaged ones (${toRepair}) count as in repair until they are marked repaired.`}</p>}
      {problem && <p role="alert" style={{ fontSize:12, color:B.red, fontWeight:600, margin:"0 0 10px" }}>{problem}</p>}
      <button onClick={save} disabled={saving || !!problem} style={{ ...btnP, width:"100%", opacity:saving || problem ? .5 : 1, marginTop:4 }}>
        {saving ? "Processing..." : single ? "Return Item" : `Return ${qty || ""}`}
      </button>
    </Modal>
  );
}

export function DueDateDialog({ item: live, loanId, onClose, onSave }) {
  const { item, saving, hold, release } = useSaving(live);
  const { loans, quantity } = itemStock(item);
  const loan = loans.find(l => l.id === loanId);
  const [from] = useState(loan?.returnDate || "");
  const [returnDate, setReturnDate] = useState(from);
  async function save() {
    hold();
    if (!await onSave({ loanId, returnDate, from })) release();
  }
  return (
    <Modal open onClose={onClose} title={`Due Date: ${item.description || ""}`}>
      {!loan ? <p style={{ fontSize:14, color:B.textMid, margin:0 }}>This has already been returned.</p> : <>
        <div style={box}><strong>{loan.person}</strong>{quantity > 1 && ` has ${loan.qty}`} · {loan.returnDate ? `due ${loan.returnDate}` : "no due date"}</div>
        <FF label="Expected Return"><input style={inp} type="date" min={loan.date || undefined} value={returnDate} onChange={e => setReturnDate(e.target.value)} /></FF>
        <p style={{ fontSize:12, color:B.textLight, margin:"-8px 0 14px" }}>Leave it blank for no due date.</p>
        <button onClick={save} disabled={saving || returnDate === loan.returnDate} style={{ ...btnP, width:"100%", opacity:saving || returnDate === loan.returnDate ? .5 : 1 }}>{saving ? "Saving..." : "Save Due Date"}</button>
      </>}
    </Modal>
  );
}

export function RepairedDialog({ item: live, onClose, onSave }) {
  const { item, saving, hold, release } = useSaving(live);
  const { repairQty } = itemStock(item);
  const [typed, setTyped] = useState(null);
  const qty = wholeUnits(typed ?? repairQty);
  const ok = qty && qty <= repairQty;
  async function save() {
    hold();
    if (!await onSave(qty)) release();
  }
  return (
    <Modal open onClose={onClose} title={`Repaired: ${item.description || ""}`}>
      <div style={box}><strong>{repairQty}</strong> in repair{item.repairIssue && `: ${item.repairIssue}`}</div>
      <QtyField label="How many are repaired?" value={typed ?? String(repairQty)} onChange={setTyped} max={repairQty} />
      <button onClick={save} disabled={saving || !ok} style={{ ...btnP, width:"100%", opacity:saving || !ok ? .5 : 1, fontFamily:f1 }}>{saving ? "Saving..." : "Mark Repaired"}</button>
    </Modal>
  );
}
