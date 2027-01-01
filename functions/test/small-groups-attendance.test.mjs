// COH-022. Invented people only: this repo is public.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { personRows, sortRows, alsoCame, groupRows, changesSince } from '../../src/lib/smallGroupsAttendance.js';
const { assemble, loadAttendance, diffSnapshots } = createRequire(import.meta.url)('../lib/smallGroups.js');

const D = d => `2026-${d}T20:00:00Z`;
const P = (id, joined, x = {}) => ({ id, name: `P${id}`, child: false, attendee: true, groups: Object.keys(joined), leads: [], joined, ...x });
const data = {
  groups: [{ id: 'g1', name: 'A' }, { id: 'g2', name: 'B' }],
  people: [P('1', { g1: D('01-01'), g2: D('01-01') }), P('2', { g1: D('10-15') }), P('3', { g1: D('01-01') }), P('4', { g1: D('12-20') }), P('5', { g2: D('01-01') }, { child: true })],
};
const att = { groups: {
  g1: [{ id: 'd', at: D('12-01'), total: 0, present: [] }, { id: 'c', at: D('11-01'), total: 3, present: ['1', '2'] }, { id: 'b', at: D('10-01'), total: 2, present: ['1', '2'] }, { id: 'a', at: D('03-01'), total: 1, present: ['1'] }],
  g2: [{ id: 'e', at: D('11-05'), total: 1, present: ['5'] }] } };

test('meetings count from joining, earlier visits count too, and unmarked meetings never do', () => {
  const by = Object.fromEntries(personRows(data, att, { from: D('09-01') }).map(r => [r.key, r]));
  assert.deepEqual([by['1-g1'].present, by['1-g1'].of], [2, 2]);
  assert.deepEqual([by['2-g1'].present, by['2-g1'].of], [2, 2]); // came on 10-01, joined 10-15
  assert.deepEqual([by['3-g1'].present, by['3-g1'].of, by['3-g1'].last], [0, 2, '']);
  assert.deepEqual([by['4-g1'].of, by['4-g1'].counted], [0, 0]);
  assert.deepEqual([by['1-g2'].present, by['1-g2'].of], [0, 1]); // each group on its own
  assert.equal(personRows(data, att, { from: D('01-01'), group: 'g2', age: 'child' }).length, 1);
});

test('opens by name; sorting by last came puts nothing-to-count last either way', () => {
  const rows = personRows(data, att, { from: D('09-01'), group: 'g1' });
  assert.equal(sortRows(rows).map(r => r.id).join(''), '1234');
  assert.equal(sortRows(rows, 'last').map(r => r.id).join(''), '3124');
  assert.equal(sortRows(rows, 'last', true).map(r => r.id).join(''), '1234');
});

test('names sort by last name; present sorts by share, with nothing to count last', () => {
  const r = (name, lastName, present, of) => ({ name, lastName, groupName: '', present, of, counted: of });
  const rows = [r('Amy Zed', 'Zed', 1, 4), r('Zoe Ash', 'Ash', 0, 0), r('Bo Moss', 'Moss', 2, 2)];
  assert.deepEqual(sortRows(rows).map(x => x.lastName), ['Ash', 'Moss', 'Zed']);
  assert.deepEqual(sortRows(rows, 'present').map(x => x.lastName), ['Zed', 'Moss', 'Ash']);
  assert.deepEqual(sortRows(rows, 'present', true).map(x => x.lastName), ['Moss', 'Zed', 'Ash']);
});

test('also came: anyone marked who is not on that roster now, with dates', () => {
  const a = { names: { v: { first: 'Vi', last: 'Sitor' } }, groups: { g1: [{ at: D('11-01'), total: 3, present: ['1', 'v', '5'], guests: ['v'] }, { at: D('10-01'), total: 1, present: ['v'], guests: ['v'] }, { at: D('02-01'), total: 1, present: ['gone'] }] } };
  assert.deepEqual(alsoCame(data, a, 'g1', D('09-01')).map(r => [r.name, r.visitor, r.dates.length]), [['P5', false, 1], ['Vi Sitor', true, 2]]);
});

test('group facts', () => {
  const [a] = groupRows(data, att, D('09-01'));
  assert.deepEqual([a.members, a.last, a.recorded, a.meetings, a.average], [4, D('11-01'), 2, 3, 2.5]);
});

test('each kind of change is found once, and an ended group is one entry', () => {
  const S = (groups, people) => ({ groups: groups.map(id => ({ id, name: id })), people });
  const before = S(['g1', 'g2', 'g3'], [P('1', { g1: 'j1' }), P('2', { g1: 'j' }, { leads: ['g1'] }), P('3', { g1: 'j' }), P('4', { g3: 'j' }), P('5', {})]);
  const after = S(['g1', 'g2', 'g4'], [P('1', {}), P('2', { g1: 'j' }), P('3', { g1: 'j' }, { leads: ['g1'] }), P('4', {}), P('6', { g4: 'j' })]);
  const out = diffSnapshots(before, after, 'T');
  assert.deepEqual(out.map(e => [e.type, e.person || e.group]).sort(), [
    ['group_off', 'g3'], ['group_on', 'g4'], ['leader_off', '2'], ['leader_on', '3'], ['left', '1'], ['list_off', '5'], ['list_on', '6']].sort());
  assert.equal(out.find(e => e.type === 'left').joined, 'j1');
  assert.deepEqual(diffSnapshots(after, after, 'T'), []);
  // A snapshot from before join dates were kept still compares.
  const old = S(['g1'], [{ id: '9', name: 'P9', missing: true, groups: ['g1'], attendee: true }]);
  assert.deepEqual(diffSnapshots(old, S(['g1'], []), 'T').map(e => e.type), ['left', 'list_off']);
});

test('a roster that comes back empty is one entry, not everyone leaving', () => {
  const S = people => ({ groups: [{ id: 'g1', name: 'A' }], people });
  const out = diffSnapshots(S([P('1', { g1: 'j' }), P('2', { g1: 'j' })]), S([P('1', {}), P('2', {})]), 'T');
  assert.deepEqual(out.map(e => [e.type, e.count]), [['group_empty', 2]]);
});

test('changes since a date: joins from Planning Center, the rest from the log', () => {
  const c = changesSince(data, { entries: [{ at: D('12-02'), type: 'left', name: 'X' }, { at: D('05-01'), type: 'left', name: 'Y' }] }, D('10-01'));
  assert.deepEqual(c.joined.map(e => e.person), ['4', '2']);
  assert.deepEqual(c.left.map(e => e.name), ['X']);
  assert.equal(changesSince(data, null, D('01-02')).left.length, 0);
});

test('reading attendance: canceled and future meetings skipped, only names kept, settled meetings reused', async () => {
  const now = Date.parse(D('12-31')), asked = [];
  const ev = (id, at, canceled = false) => ({ id, attributes: { starts_at: at, canceled, visitors_count: 3 } });
  const mark = (id, attended = true) => ({ attributes: { attended, role: id === 'v' ? 'visitor' : 'member' }, relationships: { person: { data: { id } } } });
  const all = async path => {
    asked.push(path);
    return { included: [{ type: 'Person', id: 'v', attributes: { first_name: 'Vi', last_name: 'Sitor', phone_numbers: ['555'], email_addresses: ['x'] } }], data: path.includes('/attendances') ? [mark('1'), mark('v'), mark('3', false)] : [ev('old', D('05-01')), ev('new', D('12-20')), ev('x', D('12-21'), true), ev('later', '2027-02-01T00:00:00Z')] };
  };
  const args = { all, groups: [{ id: 'g1' }], now };
  const r = await loadAttendance(args);
  assert.deepEqual(r.groups.g1.map(m => [m.id, m.total, m.present, m.guests, m.visitors]), [['new', 2, ['1', 'v'], ['v'], 3], ['old', 2, ['1', 'v'], ['v'], 3]]);
  assert.deepEqual(r.names, { v: { first: 'Vi', last: 'Sitor' } });
  asked.length = 0;
  assert.deepEqual(await loadAttendance({ ...args, previous: r }), r);
  assert.deepEqual(asked.filter(p => p.includes('/attendances')).length, 1);
});

test('join dates are kept, even for a record that was not found', () => {
  const s = assemble({ groups: data.groups, memberships: [{ groupId: 'g1', personId: '1', role: 'leader', joinedAt: 'J' }, { groupId: 'g1', personId: '2', joinedAt: 'K' }],
    attendeeIds: [], people: [{ id: '1', attributes: { name: 'P1' } }], households: [], addresses: [] });
  assert.deepEqual(s.people.map(p => p.joined), [{ g1: 'J' }, { g1: 'K' }]);
  assert.deepEqual(s.people[0].leads, ['g1']);
});
