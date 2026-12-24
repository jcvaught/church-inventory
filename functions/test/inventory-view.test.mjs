// COH-018 Batch 2 — search, remembered filters, Space links and error wording.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesSearch, liveFilter, locationForSpace } from '../../src/lib/inventoryView.js';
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
