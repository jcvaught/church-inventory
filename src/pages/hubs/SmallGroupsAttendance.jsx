// Small Groups Hub, Attendance tab (COH-022). Facts only: no flags, scores or
// "low" colors, and it opens by last name. Names are never put in aria-label or title.
import { useMemo, useState } from 'react';
import { B, inp } from '../../components/brand/tokens.js';
import { useSmallGroupsDoc } from '../../hooks/useSmallGroupsDoc.js';
import { alsoCame, daysAgo, groupRows, personRows, sortRows } from '../../lib/smallGroupsAttendance.js';
import { Btn, PersonLink, Row, Table, card, day, heading, muted } from './smallGroupsParts.jsx';

const PERIODS = [['91', 'Last 3 months'], ['182', 'Last 6 months'], ['365', 'Last 12 months']];
const BY_NAME = { key: 'name', down: false };

export function SmallGroupsAttendance({ churchId, data, failedLast }) {
  const { loading, data: attendance, failed } = useSmallGroupsDoc(churchId, 'attendance');
  const [days, setDays] = useState('182');
  const [age, setAge] = useState('adult');
  const [picked, setGroup] = useState(null); // null: none chosen; '': everyone
  const group = picked && !data.groups.some(g => g.id === picked) ? null : picked; // it ended while open
  const [sort, setSort] = useState(BY_NAME);
  const from = useMemo(() => daysAgo(Number(days)), [days]);
  const groups = useMemo(() => groupRows(data, attendance, from), [data, attendance, from]);
  const rows = useMemo(() => (group === null ? [] : sortRows(personRows(data, attendance, { from, group, age }), sort.key, sort.down)), [data, attendance, from, group, age, sort]);

  if (!attendance) {
    return <p role="status" style={{ ...card, ...muted, padding: 30 }}>
      {loading ? 'Loading attendance…' : failed ? "Attendance couldn't be loaded. Check your connection and reload the page." : 'No attendance has been loaded from Planning Center yet. It loads with the next update.'}
    </p>;
  }
  const choose = (id) => { setGroup(id); setSort(BY_NAME); };
  const chosen = groups.find(g => g.id === group);
  const meetings = chosen ? (attendance.groups?.[group] || []).filter(m => m.at >= from) : [];
  const others = chosen ? alsoCame(data, attendance, group, from) : [];
  const select = { ...inp, minHeight: 42, padding: '8px 10px', width: 'auto' };
  const lastCame = (r) => (r.last ? day(r.last) : r.counted ? (r.joined > attendance.since ? 'Not since joining' : 'Not in the last 12 months') : 'No recorded meetings since joining');

  return (
    <section style={card}>
      <p style={{ ...muted, marginBottom: 10 }}>
        This is only what group leaders marked in Planning Center. Absence here doesn&apos;t say why, and a meeting where no one was marked isn&apos;t counted.
      </p>
      {failedLast && <p role="status" style={{ padding: 10, margin: '0 0 10px', borderRadius: 10, background: B.goldLight, fontSize: 14 }}>
        Attendance didn&apos;t load in the last update. This is from {attendance.updatedAt?.toDate ? day(attendance.updatedAt.toDate()) : 'an earlier one'}.
      </p>}
      <label style={{ fontSize: 14 }}>Show{' '}
        <select value={days} onChange={e => setDays(e.target.value)} style={select}>{PERIODS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      </label>

      <h3 style={heading}>Groups</h3>
      <Table columns={[['Group'], ['Members'], ['Last marked'], ['Meetings marked'], ['Average marked present']]}>
        {groups.map(g => <Row key={g.id} cells={[
          <Btn key="b" on={group === g.id} onClick={() => choose(g.id)}>{g.name}</Btn>,
          g.members, g.last ? day(g.last) : 'Not in the last 12 months', `${g.recorded} of ${g.meetings}`, g.average === null ? '' : g.average.toFixed(1),
        ]} />)}
      </Table>
      <div style={{ marginTop: 10 }}><Btn on={group === ''} onClick={() => choose('')}>Everyone in a group</Btn></div>

      {group === null ? <p style={{ ...muted, marginTop: 12 }}>Choose a group to see its people and meetings.</p> : (
        <div data-testid="sg-attendance-people">
          <h3 style={heading}>{chosen ? chosen.name : 'Everyone in a group'}</h3>
          <label style={{ fontSize: 14 }}>People{' '}
            <select value={age} onChange={e => setAge(e.target.value)} style={select}>
              <option value="adult">Adults</option><option value="child">Children</option><option value="">Adults and children</option>
            </select>
          </label>
          <Table sort={sort} onSort={setSort} columns={[['Person', 'name'], ...(chosen ? [] : [['Group', 'group']]), ['Joined', 'joined'], ['Last came', 'last'], ['Present', 'present']]}>
            {rows.map(r => <Row key={r.key} cells={[
              <span key="n"><PersonLink id={r.id}>{r.name}</PersonLink>{r.leader ? ' (leader)' : ''}{r.child ? ' (child)' : ''}</span>,
              ...(chosen ? [] : [r.groupName]),
              r.joined ? day(r.joined) : '', lastCame(r), r.of ? `${r.present} of ${r.of}` : '',
            ]} />)}
          </Table>
          {!rows.length && <p style={muted}>No one to show.</p>}
          {chosen && <>
            <h3 style={heading}>Also came ({others.length})</h3>
            <p style={{ ...muted, marginBottom: 6 }}>Marked present in this period, but not on the group&apos;s roster now. They were marked as members unless it says visitor. Includes children.</p>
            {others.length > 0 && <Table columns={[['Person'], ['Dates']]}>
              {others.map(r => <Row key={r.id} cells={[<PersonLink key="n" id={r.id}>{r.name}</PersonLink>, r.dates.map(d => day(d.at) + (d.visitor ? ' (visitor)' : '')).join('; ')]} />)}
            </Table>}
            <h3 style={heading}>Meetings</h3>
            {!meetings.length && <p style={muted}>No meetings on the calendar in this period.</p>}
            {meetings.length > 0 && <Table columns={[['Date'], ['Marked present'], ['Visitors counted, not named']]}>
              {meetings.map(m => <Row key={m.id} cells={[day(m.at), m.total || 'None marked', m.visitors ?? '']} />)}
            </Table>}
          </>}
        </div>
      )}
    </section>
  );
}
