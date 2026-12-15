import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMaterialShortage,
  computeEligibleMaterialReturnQty,
  computeProductionCostMetrics
} from '../services/manufacturingService.js';

test('computeMaterialShortage accounts for available and existing reservations', () => {
  assert.equal(computeMaterialShortage(100, 65, 0), 35);
  assert.equal(computeMaterialShortage(100, 65, 35), 0);
  assert.equal(computeMaterialShortage(50, 70, 0), 0);
});

test('computeEligibleMaterialReturnQty caps returnable qty to unconsumed issued qty', () => {
  assert.equal(computeEligibleMaterialReturnQty(50, 38, 0), 12);
  assert.equal(computeEligibleMaterialReturnQty(50, 38, 5), 7);
  assert.equal(computeEligibleMaterialReturnQty(50, 50, 0), 0);
});

test('computeProductionCostMetrics calculates variance and unit material cost', () => {
  const metrics = computeProductionCostMetrics({
    plannedMaterialCost: 10000,
    actualMaterialCost: 11200,
    returnedMaterialValue: 500,
    scrapValue: 300,
    acceptedFinishedGoodsQty: 8
  });

  assert.equal(metrics.materialVariance, 1200);
  assert.equal(metrics.unitMaterialCost, 1400);
});

