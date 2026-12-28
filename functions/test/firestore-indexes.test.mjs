// COH-019 — a fieldOverrides entry REPLACES Firestore's automatic single-field
// indexes. workItems.dueDate once listed only COLLECTION_GROUP entries, so the
// calendar feed's per-church query had no index and every fetch returned 500.
// The emulator does not enforce indexes, so this file is the only local guard.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const config = JSON.parse(readFileSync(new URL('../../firestore.indexes.json', import.meta.url), 'utf8'));

test('workItems.dueDate is indexed for one church and across churches', () => {
  const matches = config.fieldOverrides.filter(
    o => o.collectionGroup === 'workItems' && o.fieldPath === 'dueDate',
  );
  assert.equal(matches.length, 1, 'exactly one override: sendTaskDueReminders needs its COLLECTION_GROUP index');
  const [override] = matches;
  assert.deepEqual(override.indexes.map(i => `${i.queryScope}:${i.order}`).sort(), [
    'COLLECTION:ASCENDING', // icsCalendarFeed
    'COLLECTION:DESCENDING',
    'COLLECTION_GROUP:ASCENDING', // sendTaskDueReminders
    'COLLECTION_GROUP:DESCENDING',
  ]);
});
