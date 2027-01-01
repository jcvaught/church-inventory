// Invented people only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, pickGroup, atSameSpot, slices, summarize, overview, byHousehold, NO_FILTERS, OUTSIDE } from '../../src/lib/smallGroupsMap.js';
const P = (id, groups, x = {}) => ({ id, name: id, groups, child: false, attendee: true, membership: 'Member', status: groups.length ? 'enrolled' : 'none', lat: 1, lng: 1, household: null, ...x });
const people = [P('a', ['1']), P('b', ['1', '2']), P('c', ['3']), P('d', []), P('e', [], { status: 'partly', child: true })];
const ids = f => people.filter(p => matches(p, { ...NO_FILTERS, ...f })).map(p => p.id).join('');

test('views, one group, several groups, and the people around them', () => {
  assert.equal(ids({}), 'abcde');
  assert.equal(ids({ view: 'in' }), 'abc');
  assert.equal(ids({ view: 'out' }), 'de');
  assert.equal(ids({ groups: ['2'] }), 'b');
  assert.equal(ids({ groups: ['2', '3'] }), 'bc');
  assert.equal(ids({ groups: ['3'], near: true }), 'cde');
  assert.equal(ids({ view: 'out', status: 'partly' }), 'e');
  assert.equal(ids({ age: 'adult' }), 'abcd');
});
test('picking groups', () => {
  const one = pickGroup({ ...NO_FILTERS, view: 'out' }, '1', false);
  assert.deepEqual([one.groups, one.view], [['1'], 'all']);
  assert.deepEqual(pickGroup(one, '1', false).groups, []);
  const two = pickGroup(one, '2', true);
  assert.deepEqual(two.groups, ['1', '2']);
  assert.deepEqual(pickGroup(two, '1', true).groups, ['2']);
  assert.deepEqual(pickGroup(two, '1', false).groups, ['1']);
});
test('a dot is split by share, and a person in two groups counts once', () => {
  const s = slices([people[1], people[3]], NO_FILTERS, g => 'c' + g);
  assert.deepEqual(s, [['c1', 0.25], ['c2', 0.25], [OUTSIDE, 0.5]]);
  assert.deepEqual(slices([people[1]], { ...NO_FILTERS, groups: ['2'] }, g => 'c' + g), [['c2', 1]]);
});
test('two households at one address stay separate; people with no household are not merged', () => {
  const same = [P('x', [], { household: 'h1' }), P('y', [], { household: 'h2' }), P('z', []), P('w', [])];
  assert.equal(atSameSpot(same).length, 1);
  assert.equal(byHousehold(same).length, 4);
  assert.deepEqual(summarize(same), { total: 4, inGroup: 0, outside: 4, outsideHomes: 4 });
});
test('the rate uses attendees only, and an address outage is not something to fix', () => {
  const o = overview({ groups: [{}], people: [P('a', ['1']), P('b', ['1'], { attendee: false }), P('c', [], { lat: undefined, reason: 'No address' }), P('d', [], { lat: undefined, reason: 'Lookup unavailable' })] });
  assert.deepEqual([o.inGroup, o.outside, +o.rate.toFixed(3), o.toFix, o.waiting], [2, 2, 0.333, 1, 1]);
});
