import { useCallback, useEffect, useRef, useState } from 'react';
import { B, f1 } from '../brand/tokens.js';

// A page message that stays visible while a dialog is open. Modal sits at
// z-index 1000 with a blurred backdrop, so an in-page banner is unreadable
// exactly when a form reports a problem (COH-018).
//   const { msg, flash, flashError, clearFlash } = useFlash();
//   <FlashToast msg={msg} onClose={clearFlash} />
export function useFlash() {
  const [msg, setMsg] = useState(null);
  const timer = useRef(null);
  const show = useCallback((text, isError) => {
    clearTimeout(timer.current); // an older message's timer must not cut this one short
    setMsg({ text, isError });
    timer.current = setTimeout(() => setMsg(null), isError ? 8000 : 5000);
  }, []);
  const flash = useCallback((text) => show(text, false), [show]);
  const flashError = useCallback((text) => show(text, true), [show]);
  const clearFlash = useCallback(() => { clearTimeout(timer.current); setMsg(null); }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { msg, flash, flashError, clearFlash };
}

export function FlashToast({ msg, onClose }) {
  if (!msg) return null;
  const color = msg.isError ? B.red : B.teal;
  return (
    <div role={msg.isError ? 'alert' : 'status'}
      style={{ position:'fixed', top:'calc(12px + env(safe-area-inset-top, 0px))', left:'50%', transform:'translateX(-50%)', zIndex:1200, width:'max-content', maxWidth:'min(92vw, 520px)', display:'flex', alignItems:'center', gap:12, padding:'10px 16px', borderRadius:10, background:msg.isError?'#FEE8E8':B.tealPale, border:`1px solid ${color}`, color, fontWeight:600, fontSize:13, fontFamily:f1, boxShadow:'0 8px 28px rgba(27,42,74,0.22)' }}>
      <span style={{ flex:1 }}>{msg.text}</span>
      <button onClick={onClose} aria-label="Dismiss message" style={{ border:'none', background:'none', cursor:'pointer', color:'inherit', fontSize:18, lineHeight:1, padding:'4px 6px', fontWeight:700 }}>&times;</button>
    </div>
  );
}
