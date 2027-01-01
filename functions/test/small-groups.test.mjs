// Invented people and places only: this repo is public.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { classifyAddress, acceptMatch, geocode, assemble, placePeople, makeClient } = createRequire(import.meta.url)('../lib/smallGroups.js');

const person = (id, hh = [], addr = [], extra = {}) => ({ id, attributes: { name: `P${id}`, ...extra },
  relationships: { households: { data: hh.map(i => ({ id: i })) }, addresses: { data: addr.map(i => ({ id: i })) } } });
const base = { groups: [{ id: 'g1', name: 'A' }, { id: 'g2', name: 'B' }], households: [], addresses: [] };
const asked = classifyAddress({ street_line_1: '12 Oak St', city: 'Testville', state: 'VA', zip: '00001' });

test('addresses are sorted into usable and the reason they are not', () => {
  assert.equal(classifyAddress(null).reason, 'No address');
  assert.equal(classifyAddress({ street_line_1: 'P.O. Box 9', city: 'X', state: 'VA' }).reason, 'PO box');
  assert.equal(classifyAddress({ street_line_1: 'Oak St', city: 'X', state: 'VA' }).reason, 'Incomplete address');
  assert.ok(asked.key);
});

test('a near miss from the geocoder is not accepted', () => {
  assert.equal(acceptMatch(asked, '12 OAK ST, TESTVILLE, VA, 00001'), true);
  assert.equal(acceptMatch(asked, '14 OAK ST, TESTVILLE, VA, 00001'), false);
  assert.equal(acceptMatch(asked, '12 ELM ST, TESTVILLE, VA, 00001'), false);
  assert.equal(acceptMatch(asked, '12 OAK ST, ELSEWHERE, VA, 00009'), false);
});

test('status, two groups, two households and borrowed addresses', () => {
  const s = assemble({ ...base,
    memberships: [{ groupId: 'g1', personId: '1', role: 'leader' }, { groupId: 'g2', personId: '1', role: 'member' }],
    attendeeIds: ['1', '2', '3', '4', '5'],
    people: [person('1', ['10'], ['a']), person('2', ['10']), person('3', ['20']), person('4'), person('5', ['20', '10'])],
    households: [{ id: '10', attributes: { name: 'H10', primary_contact_id: '1' } }, { id: '20', attributes: { name: 'H20', primary_contact_id: '3' } }],
    addresses: [{ id: 'a', attributes: { street_line_1: '12 Oak St', primary: true } }] });
  const by = Object.fromEntries(s.people.map(p => [p.id, p]));
  assert.equal(s.people.length, 5);
  assert.deepEqual(by[1].groups, ['g1', 'g2']);
  assert.deepEqual(by[1].leads, ['g1']);
  assert.deepEqual([1, 2, 3, 4, 5].map(i => by[i].status), ['enrolled', 'partly', 'none', 'unknown', 'partly']);
  assert.equal(by[2].address.street_line_1, '12 Oak St');
  assert.equal(by[5].household, '10');
});

test('geocoder results are read by row, and the street address is not kept', async () => {
  const reply = '"0","12 Oak St, Testville, VA, 00001","Match","Exact","12 OAK ST, TESTVILLE, VA, 00001","-77.5,38.9","1","L"';
  const spots = await geocode([asked, asked], async () => ({ ok: true, text: async () => reply }));
  assert.deepEqual(spots.get(asked.key), { lat: 38.9, lng: -77.5 });
  const placed = await placePeople({ groups: [], people: [{ id: '1', address: { street_line_1: '12 Oak St', city: 'Testville', state: 'VA', zip: '00001' } }, { id: '2', address: null }] }, async () => spots);
  assert.deepEqual(placed.people, [{ id: '1', lat: 38.9, lng: -77.5 }, { id: '2', reason: 'No address' }]);
});

test('errors carry a status code and no address or URL', async () => {
  const fail = async () => ({ ok: false, status: 500, headers: new Map() });
  await assert.rejects(geocode([asked], fail), e => /500/.test(e.message) && !/Oak|http/.test(e.message));
  await assert.rejects(makeClient('a', 'b', fail)('people/v2/people'), e => /500/.test(e.message) && !/http/.test(e.message));
});
