// COH-020 Batch B — supplies without a count or without an alert level.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCounted, isLowStock, stockLevel, stockText, parseCount, changeStock } from '../../src/lib/supplyStock.js';
import server from '../lib/attention.js';

test('low needs both a count and an alert level; a real 0 is out either way', () => {
  const level = (quantity, minQuantity) => stockLevel({ quantity, minQuantity });
  assert.deepEqual([level(null, 5), level(undefined, 5), level(null, null)], ['uncounted', 'uncounted', 'uncounted']);
  assert.deepEqual([level(0, null), level(0, 0), level(0, 5)], ['out', 'out', 'out']);
  assert.deepEqual([level(5, 5), level(6, 5), level(1, null)], ['low', 'ok', 'ok']);
  assert.equal(isLowStock({ quantity: 0, minQuantity: null }), false);
});
test('the server copy agrees for every kind of value', () => {
  const values = [null, undefined, 0, 1, 5, -1, NaN, Infinity, '', '3'];
  for (const quantity of values) for (const minQuantity of values) {
    const s = { quantity, minQuantity };
    assert.equal(server.isCounted(s), isCounted(s), JSON.stringify(s));
    assert.equal(server.isLowStock(s), isLowStock(s), JSON.stringify(s));
  }
});
test('a blank box is null, 0 is kept, a negative or invalid entry is refused', () => {
  assert.deepEqual(['', ' ', null, undefined, '0', 0, '7', '-1', 'x'].map(parseCount), [null, null, null, null, 0, 0, 7, undefined, undefined]);
});
test('stock text', () => {
  assert.equal(stockText({ quantity: 0, unit: 'box' }), '0 box');
  assert.equal(stockText({ quantity: 3 }), '3');
  assert.equal(stockText({ quantity: null, unit: 'box' }), 'Not counted');
});
test('use and restock work from the current count and refuse an uncounted supply', () => {
  assert.deepEqual(changeStock({ quantity: 5 }, 'use', { qty: '2' }), { updates: { quantity: 3 } });
  assert.match(changeStock({ quantity: 1 }, 'use', { qty: 2 }).error, /Only 1 left/);
  assert.deepEqual(changeStock({ quantity: 0 }, 'restock', { qty: '4', now: 'T' }), { updates: { quantity: 4, lastRestocked: 'T' } });
  for (const action of ['use', 'restock']) {
    assert.match(changeStock({ quantity: null }, action, { qty: 1 }).error, /not counted/);
    for (const qty of ['0', '-1', '', 'x']) assert.ok(changeStock({ quantity: 5 }, action, { qty }).error, `${action} ${qty}`);
    assert.match(changeStock(null, action, { qty: 1 }).error, /no longer exists/);
  }
});
test('a first count can be set once, with or without an alert level', () => {
  assert.deepEqual(changeStock({ quantity: null, minQuantity: null }, 'set_count', { quantity: '12', minQuantity: '' }), { updates: { quantity: 12, minQuantity: null } });
  assert.deepEqual(changeStock({}, 'set_count', { quantity: '0', minQuantity: '3' }), { updates: { quantity: 0, minQuantity: 3 } });
  assert.match(changeStock({ quantity: 0 }, 'set_count', { quantity: 4 }).error, /already set the count to 0/);
  for (const quantity of ['', '-1', 'x']) assert.ok(changeStock({}, 'set_count', { quantity }).error);
  assert.ok(changeStock({}, 'set_count', { quantity: 1, minQuantity: '-1' }).error);
});
test('a corrected count is refused when the count moved while the form was open', () => {
  assert.deepEqual(changeStock({ quantity: 5 }, 'correct_count', { quantity: 9, from: 5 }), { updates: { quantity: 9 } });
  assert.deepEqual(changeStock({ quantity: 5 }, 'correct_count', { quantity: null, from: 5 }), { updates: { quantity: null } });
  assert.deepEqual(changeStock({}, 'correct_count', { quantity: 0, from: null }), { updates: { quantity: 0 } });
  for (const quantity of [-1, NaN, 'x']) assert.ok(changeStock({ quantity: 5 }, 'correct_count', { quantity, from: 5 }).error);
  assert.match(changeStock({ quantity: 3 }, 'correct_count', { quantity: 9, from: 5 }).error, /changed to 3 while/);
  assert.match(changeStock({ quantity: 0 }, 'correct_count', { quantity: 9 }).error, /changed to 0 while/);
  assert.match(changeStock({ quantity: null }, 'correct_count', { quantity: 9, from: 5 }).error, /changed to not counted/);
});
