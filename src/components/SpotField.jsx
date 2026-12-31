import { useId, useMemo } from 'react';
import { inp } from './brand/tokens.js';
import { FF } from './primitives/FF.jsx';
import { spotsAt } from '../lib/inventoryView.js';

// Where inside a location a thing sits ("Metal Cabinet Two"). Suggests the spots that
// location already uses; canonicalSpot() then keeps one spelling when it is saved.
export function SpotField({ value, onChange, location, records, label = 'Spot (optional)' }) {
  const listId = useId();
  const spots = useMemo(() => spotsAt(records, location), [records, location]);
  return (
    <FF label={label}>
      <input aria-label="Spot" style={inp} list={listId} autoComplete="off" maxLength={80} value={value} onChange={e => onChange(e.target.value)} placeholder="e.g. Metal Cabinet Two" />
      <datalist id={listId}>{spots.map(s => <option key={s} value={s} />)}</datalist>
    </FF>
  );
}
