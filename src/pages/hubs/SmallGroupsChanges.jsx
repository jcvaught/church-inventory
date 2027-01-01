// Small Groups Hub, Changes tab (COH-022): who joined and left since a date.
import { useMemo, useState } from 'react';
import { inp } from '../../components/brand/tokens.js';
import { useSmallGroupsDoc } from '../../hooks/useSmallGroupsDoc.js';
import { changesSince, daysAgo } from '../../lib/smallGroupsAttendance.js';
import { PersonLink, Row, Table, card, day, heading, muted } from './smallGroupsParts.jsx';

const localDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

const GROUP_CHANGE = { group_on: 'Started with', group_off: 'Ended with', group_empty: 'Now has no members; had' };

function Section({ title, rows, columns, cells, none = 'None.' }) {
  return <>
    <h3 style={heading}>{title} ({rows.length})</h3>
    {rows.length ? <Table columns={columns}>{rows.map((r, i) => <Row key={i} cells={cells(r)} />)}</Table> : <p style={muted}>{none}</p>}
  </>;
}

export function SmallGroupsChanges({ churchId, data }) {
  const { loading, data: changes, failed } = useSmallGroupsDoc(churchId, 'changes');
  const [since, setSince] = useState(() => localDay(daysAgo(30)));
  const c = useMemo(() => {
    const start = new Date(`${since}T00:00:00`);
    return Number.isNaN(start.getTime()) ? null : changesSince(data, changes, start.toISOString());
  }, [data, changes, since]);

  if (loading || failed) return <p role="status" style={{ ...card, ...muted, padding: 30 }}>{failed ? "Changes couldn't be loaded. Check your connection and reload the page." : 'Loading changes…'}</p>;
  const who = (r) => <PersonLink key="n" id={r.person}>{r.name}</PersonLink>;
  return (
    <section style={card}>
      <label style={{ fontSize: 14 }}>Since{' '}
        <input type="date" value={since} onChange={e => setSince(e.target.value)} style={{ ...inp, width: 'auto', minHeight: 42, padding: '8px 10px' }} />
      </label>
      <p style={{ ...muted, marginTop: 8 }}>
        {changes?.since ? `Joining dates come from Planning Center. Everything else has been tracked since ${day(changes.since)}, and is dated the day an update noticed it.` : 'Joining dates come from Planning Center. Everything else starts with the next update.'}
        {' '}When two Planning Center records are merged, it can look like someone left and joined.
      </p>
      {!c ? <p style={muted}>Choose a date.</p> : <>
        <Section title="Joined a group" rows={c.joined} columns={[['Person'], ['Group'], ['Joined']]} cells={r => [who(r), r.groupName, day(r.at)]} />
        <Section title="Left a group" rows={c.left} columns={[['Person'], ['Group'], ['Noticed'], ['Had joined']]} cells={r => [who(r), r.groupName, day(r.at), r.joined ? day(r.joined) : '']} />
        <Section title="Leader changes" rows={c.leaders} columns={[['Person'], ['Group'], ['Change'], ['Noticed']]} cells={r => [who(r), r.groupName, r.type === 'leader_on' ? 'Now a leader' : 'No longer a leader', day(r.at)]} />
        <Section title="Groups started or ended" rows={c.groups} columns={[['Group'], ['Change'], ['Noticed']]} cells={r => [r.groupName, `${GROUP_CHANGE[r.type]} ${people(r.count)}`, day(r.at)]} />
        <Section title="Added to the attendee list" rows={c.listOn} columns={[['Person'], ['Noticed']]} cells={r => [who(r), day(r.at)]} />
        <Section title="Dropped from the attendee list" rows={c.listOff} columns={[['Person'], ['Noticed']]} cells={r => [who(r), day(r.at)]} />
      </>}
    </section>
  );
}
