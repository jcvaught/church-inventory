import { useRef } from 'react';
import { btnS } from '../brand/tokens.js';

// A real button in front of the hidden file input. A <label> for a display:none
// input can't be reached by keyboard.
export function PhotoPicker({ id, label, onFile, disabled }) {
  const fileRef = useRef(null);
  return (
    <>
      <input ref={fileRef} type="file" accept="image/*" id={id} aria-label={label} tabIndex={-1} style={{ display:'none' }}
        onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) onFile(f); }} />
      <button type="button" disabled={disabled} onClick={() => fileRef.current?.click()} style={{ ...btnS, padding:'7px 16px', fontSize:13, opacity:disabled ? .6 : 1 }}>{label}</button>
    </>
  );
}
