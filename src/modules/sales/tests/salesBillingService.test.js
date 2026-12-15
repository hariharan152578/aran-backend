import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSalesLines,
  computeEligibleSalesReturnQty,
  computeCreditNoteCap
} from '../services/salesBillingService.js';

test('calculateSalesLines computes intra-state CGST+SGST, inter-state IGST, and round-off', () => {
  const intra = calculateSalesLines([{ qty: 2, unitPrice: 500, discount: 100, taxRate: 18 }], false);
  // taxable = 900, tax = 162 -> cgst 81, sgst 81, grand = 1062
  assert.equal(intra.subtotal, 1000);
  assert.equal(intra.discountTotal, 100);
  assert.equal(intra.cgstTotal, 81);
  assert.equal(intra.sgstTotal, 81);
  assert.equal(intra.igstTotal, 0);
  assert.equal(intra.grandTotal, 1062);

  const inter = calculateSalesLines([{ qty: 2, unitPrice: 500, discount: 100, taxRate: 18 }], true);
  assert.equal(inter.cgstTotal, 0);
  assert.equal(inter.igstTotal, 162);
  assert.equal(inter.grandTotal, 1062);
});

test('computeEligibleSalesReturnQty enforces invoiced minus previously returned cap', () => {
  assert.equal(computeEligibleSalesReturnQty(10, 3), 7);
  assert.equal(computeEligibleSalesReturnQty(10, 10), 0);
});

test('computeCreditNoteCap prevents credit note from exceeding invoice balance', () => {
  assert.equal(computeCreditNoteCap(5000, 1200), 3800);
  assert.equal(computeCreditNoteCap(5000, 5000), 0);
});

