// COH-018 Batch 2 — search, remembered filters, Space links and error wording.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesSearch, liveFilter, locationForSpace, sortByName, spotsAt, canonicalSpot, placeText, generateId, changedPlace } from '../../src/lib/inventoryView.js';
import { csvCell, itemsCSV, suppliesCSV } from '../../src/utils/csv.js';
import { describeError } from '../../src/lib/saveError.js';

test('search finds name, ID, location, Space and tag, ignoring case and outer spaces', () => {
  const item = { description: 'Mixer', itemId: 'MIX-001', location: 'Storage', roomName: 'Chapel', tags: ['Audio'] };
  for (const q of ['mix', 'mix-001', 'STORAGE', 'chapel', ' audio ', '', '   ']) assert.ok(matchesSearch(item, q), q);
  assert.equal(matchesSearch(item, 'kitchen'), false);
  assert.ok(matchesSearch({ supplyId: 'CUP-1' }, 'cup'));
  assert.equal(matchesSearch({}, 'undefined'), false);
});
test('a remembered filter survives only while its option exists', () => {
  assert.equal(liveFilter('Storage', ['Storage'], 'all'), 'Storage');
  assert.equal(liveFilter('Old Shed', ['Storage'], 'all'), 'all');
  assert.equal(liveFilter('all', ['Storage'], 'all'), 'all');
  assert.equal(liveFilter('x', [], ''), '');
});
test('linking a Space fills Location only with a real location, and never replaces one', () => {
  assert.equal(locationForSpace('', 'sanctuary', ['Sanctuary']), 'Sanctuary');
  assert.equal(locationForSpace('', 'Room 5', ['Sanctuary']), '');
  assert.equal(locationForSpace('Storage', 'Sanctuary', ['Sanctuary', 'Storage']), 'Storage');
  assert.equal(locationForSpace('', undefined, ['Sanctuary']), '');
});
test('raw Firestore text never reaches the screen', () => {
  const raw = 'No document to update: projects/church-inventory-9615c/x';
  for (const code of ['permission-denied', 'unavailable', 'not-found', 'invalid-argument', 'something-new']) {
    const text = describeError({ code, message: raw });
    assert.ok(text && !text.includes('projects/'), code);
  }
  assert.ok(!describeError({ code: 'permission-denied', message: raw }, { listener: true }).includes('projects/'));
});
test('messages already written for people are kept', () => {
  assert.equal(describeError({ code: 'functions/failed-precondition', message: 'This job is full.' }), 'This job is full.');
  assert.equal(describeError(new Error('Pick a date first.')), 'Pick a date first.');
  assert.notEqual(describeError({ code: 'functions/internal', message: 'INTERNAL' }), 'INTERNAL');
});

// COH-020 Batch A
test('search also finds spot and notes', () => {
  const r = { description: 'Drill', spot: 'Metal Cabinet Two', notes: '2nd Drawer' };
  assert.ok(matchesSearch(r, 'cabinet two'));
  assert.ok(matchesSearch(r, '2nd drawer'));
});
test('records sort A–Z with numbers in order, without changing the source', () => {
  const src = [{ description: 'table 10' }, { description: 'Table 2' }, {}, { description: 'amp', itemId: 'B' }, { description: 'Amp', itemId: 'A' }];
  assert.deepEqual(sortByName(src).map(r => r.itemId || r.description), [undefined, 'A', 'B', 'Table 2', 'table 10']);
  assert.equal(src[0].description, 'table 10');
});
test('spots are suggested per location, one spelling each', () => {
  const recs = [
    { _docId: '1', location: 'FACP', spot: 'Cabinet Top' }, { _docId: '2', location: 'FACP', spot: 'cabinet  top ' },
    { _docId: '3', location: 'Storage', spot: 'Shelf' }, { _docId: '4', location: 'FACP' },
  ];
  assert.deepEqual(spotsAt(recs, 'FACP'), ['Cabinet Top']);
  assert.deepEqual(spotsAt(recs, ''), []);
  assert.equal(canonicalSpot(' cabinet top', recs, 'FACP'), 'Cabinet Top');
  assert.equal(canonicalSpot('cabinet top', recs, 'Storage'), 'cabinet top');
  assert.equal(canonicalSpot('CABINET TOP', recs, 'FACP', ['1', '2']), 'CABINET TOP');
  assert.equal(canonicalSpot('', recs, 'FACP'), '');
  assert.equal(placeText({ spot: 'Shelf' }), 'Shelf');
});
test('automatic IDs skip unusable words and count both lists', () => {
  assert.equal(generateId('5* Foot Ladder', []), 'FOO-001');
  assert.equal(generateId('The A/V cart', []), 'AV-001');
  assert.equal(generateId('Microphone', [{ itemId: 'MIC-004' }, { supplyId: 'mic-009' }, { itemId: 'MIC-X' }]), 'MIC-010');
  for (const blank of ['', '  ', '5 *', 'the of', undefined]) assert.equal(generateId(blank, []), '');
});
test('exported text can never run as a formula; numbers stay numbers', () => {
  for (const v of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1']) assert.ok(csvCell(v).replace(/^"/, '').startsWith("'"), v);
  assert.equal(csvCell(-3), '-3');
  assert.equal(csvCell(0), '0');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell('=HYPERLINK("x","y")'), `"'=HYPERLINK(""x"",""y"")"`);
  assert.equal(csvCell(['a', 'b']), 'a; b');
});
test('item and supply exports carry spot, tags and notes', () => {
  const [h, row] = itemsCSV([{ itemId: 'A-1', description: 'Amp', location: 'FACP', spot: 'Top', notes: 'x, y' }]).split('\n');
  assert.equal(h.split(',')[3], 'spot');
  assert.ok(row.startsWith('A-1,Amp,FACP,Top,') && row.endsWith('"x, y"'));
  const [sh, sr] = suppliesCSV([{ supplyId: 'C-1', quantity: 0, tags: ['paper'], notes: 'top' }]).split('\n');
  assert.ok(sh.endsWith('unit,tags,notes') && sr.endsWith(',0,,,paper,top'));
});
test('an edit form sends back only the place and tags the user changed', () => {
  const opened = { location: 'Old', spot: 'Shelf', tags: ['a'], description: 'x' };
  const form = { location: 'Old', spot: 'Shelf', roomDocId: '', roomName: '', tags: ['a'], description: 'x' };
  assert.deepEqual(changedPlace(form, opened), { description: 'x' });
  assert.deepEqual(changedPlace({ ...form, spot: '', tags: [] }, opened), { spot: '', tags: [], description: 'x' });
  assert.deepEqual(changedPlace({ tags: [], location: 'B' }, {}), { location: 'B' });
  assert.deepEqual(changedPlace({ ministry: 'Old' }, { ministry: 'Old' }), {});
});
