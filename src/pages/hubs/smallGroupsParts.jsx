// Shared by the Small Groups Hub's Attendance and Changes tabs.
import { B, f1, f2 } from '../../components/brand/tokens.js';

export const pcoLink = (id) => `https://people.planningcenteronline.com/people/AC${id}`;
export const card = { background: B.white, border: `1px solid ${B.sand}`, borderRadius: 14, padding: 14 };
export const muted = { color: B.textLight, fontSize: 13, fontFamily: f2, margin: 0 };
export const heading = { fontFamily: f1, fontSize: 15, fontWeight: 700, color: B.navy, margin: '16px 0 6px' };
export const day = (iso) => new Date(iso).toLocaleDateString([], { dateStyle: 'medium' });

export function Btn({ on, children, ...rest }) {
  return (
    <button type="button" aria-pressed={on} {...rest} style={{
      minHeight: 40, padding: '8px 13px', borderRadius: 10, cursor: 'pointer', fontFamily: f1, fontSize: 13, fontWeight: 600,
      border: `1px solid ${on ? B.navy : B.sand}`, background: on ? B.navy : B.white, color: on ? B.white : B.textDark,
    }}>{children}</button>
  );
}

export const PersonLink = ({ id, children }) => <a href={pcoLink(id)} target="_blank" rel="noreferrer" style={{ color: B.teal }}>{children}</a>;

// columns: [label, sort key or null]. sort/onSort are optional.
export function Table({ columns, sort, onSort, children }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, fontFamily: f2 }}>
        <thead><tr>{columns.map(([label, key]) => {
          const on = key && sort?.key === key;
          return (
            <th key={label} scope="col" aria-sort={on ? (sort.down ? 'descending' : 'ascending') : undefined} style={{ textAlign: 'left', padding: '7px 8px', fontFamily: f1, whiteSpace: 'nowrap' }}>
              {key && onSort
                ? <button type="button" onClick={() => onSort({ key, down: on ? !sort.down : false })} style={{ minHeight: 36, padding: 0, border: 'none', background: 'none', cursor: 'pointer', font: 'inherit', fontWeight: 700, color: B.navy }}>
                    {label} <span aria-hidden="true">{on ? (sort.down ? '▼' : '▲') : '↕'}</span>
                  </button>
                : label}
            </th>
          );
        })}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export const Row = ({ cells }) => <tr style={{ borderTop: `1px solid ${B.sand}` }}>{cells.map((c, i) => <td key={i} style={{ padding: 8, verticalAlign: 'top' }}>{c}</td>)}</tr>;
