import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePendingPoQty,
  computeEligibleReturnQty,
  calculatePurchaseLines,
  derivePoStatuses
} from '../services/purchaseService.js';

test('computePendingPoQty tracks partial receipts accurately', () => {
  assert.equal(computePendingPoQty(100, 0), 100);
  assert.equal(computePendingPoQty(100, 60), 40);
  assert.equal(computePendingPoQty(100, 100), 0);
});

test('computeEligibleReturnQty caps returnable quantity against accepted minus prior returns', () => {
  assert.equal(computeEligibleReturnQty(95, 5), 90);
  assert.equal(computeEligibleReturnQty(95, 95), 0);
});

test('calculatePurchaseLines splits intra-state GST into CGST+SGST and inter-state into IGST', () => {
  const intra = calculatePurchaseLines([
    { qty: 100, rate: 150, discount: 1000, taxRate: 18 },
    { qty: 50, rate: 100, discount: 0, taxRate: 18 }
  ], false);

  assert.equal(intra.subtotal, 20000);
  assert.equal(intra.discountTotal, 1000);
  assert.equal(intra.taxTotal, 3420);
  assert.equal(intra.cgstTotal, 1710);
  assert.equal(intra.sgstTotal, 1710);
  assert.equal(intra.igstTotal, 0);
  assert.equal(intra.grandTotal, 22420);

  const inter = calculatePurchaseLines([{ qty: 10, rate: 100, discount: 0, taxRate: 18 }], true);
  assert.equal(inter.cgstTotal, 0);
  assert.equal(inter.sgstTotal, 0);
  assert.equal(inter.igstTotal, 180);
  assert.equal(inter.grandTotal, 1180);
});

test('derivePoStatuses tracks receiptStatus and invoiceStatus independently', () => {
  const s1 = derivePoStatuses([
    { orderedQty: 100, receivedQty: 100, invoicedQty: 0 }
  ]);
  assert.equal(s1.receiptStatus, 'Fully Received');
  assert.equal(s1.invoiceStatus, 'Pending');

  const s2 = derivePoStatuses([
    { orderedQty: 100, receivedQty: 60, invoicedQty: 60 }
  ]);
  assert.equal(s2.receiptStatus, 'Partially Received');
  assert.equal(s2.invoiceStatus, 'Partially Invoiced');
});

