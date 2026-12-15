import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAvailableQty,
  computeShortageQty,
  computeNewAverageCost
} from './stockService.js';

test('computeAvailableQty subtracts reserved from on-hand accurately', () => {
  assert.equal(computeAvailableQty(100, 30), 70);
  assert.equal(computeAvailableQty(12.5, 4.25), 8.25);
  assert.equal(computeAvailableQty(0, 0), 0);
});

test('computeShortageQty returns positive shortage or 0 when sufficient', () => {
  assert.equal(computeShortageQty(80, 70), 10);
  assert.equal(computeShortageQty(8, 5), 3);
  assert.equal(computeShortageQty(12, 20), 0);
});

test('computeNewAverageCost calculates weighted moving average on stock receipt', () => {
  // 10 units @ 100 + 10 units @ 200 => 20 units @ 150
  assert.equal(computeNewAverageCost(10, 100, 10, 200), 150);
  // Outgoing movement does not alter avg cost
  assert.equal(computeNewAverageCost(20, 150, -5, 0), 150);
});

