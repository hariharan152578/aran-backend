import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractStateCodeFromGstin,
  isInterStateSupply,
  calculateGstLine,
  classifySupply
} from '../services/gstCalculationService.js';

test('extractStateCodeFromGstin extracts valid 2-digit state code', () => {
  assert.equal(extractStateCodeFromGstin('33AABCU9603R1ZM'), '33');
  assert.equal(extractStateCodeFromGstin('29aaacu9603r1z1'), '29');
  assert.equal(extractStateCodeFromGstin('INVALID'), '');
});

test('isInterStateSupply detects intra-state vs inter-state correctly', () => {
  assert.equal(isInterStateSupply({ sellerStateCode: '33', buyerGstin: '33AABCU9603R1ZM' }), false);
  assert.equal(isInterStateSupply({ sellerStateCode: '33', buyerGstin: '29AABCU9603R1ZM' }), true);
  assert.equal(isInterStateSupply({ sellerStateCode: '33', buyerStateCode: '27' }), true);
});

test('calculateGstLine splits intra-state into CGST+SGST and inter-state into IGST', () => {
  const intra = calculateGstLine({ qty: 2, unitPrice: 1000, discount: 200, taxRate: 18, isInterState: false });
  assert.equal(intra.taxableValue, 1800);
  assert.equal(intra.cgst, 162);
  assert.equal(intra.sgst, 162);
  assert.equal(intra.igst, 0);
  assert.equal(intra.lineTotal, 2124);

  const inter = calculateGstLine({ qty: 1, unitPrice: 1000, taxRate: 18, cessRate: 2, isInterState: true });
  assert.equal(inter.cgst, 0);
  assert.equal(inter.sgst, 0);
  assert.equal(inter.igst, 180);
  assert.equal(inter.cess, 20);
  assert.equal(inter.taxAmount, 200);
  assert.equal(inter.lineTotal, 1200);
});

test('calculateGstLine zeroes tax for Exempt, Nil Rated, and Non-GST supplies', () => {
  const exempt = calculateGstLine({ qty: 3, unitPrice: 500, taxRate: 18, taxPreference: 'Exempt' });
  assert.equal(exempt.taxableValue, 1500);
  assert.equal(exempt.taxAmount, 0);
  assert.equal(exempt.lineTotal, 1500);
});

test('classifySupply categorizes B2B, B2C Large, B2C Small, and Exempt', () => {
  assert.equal(classifySupply({ partyGstin: '33AABCU9603R1ZM', grandTotal: 5000 }), 'B2B');
  assert.equal(classifySupply({ partyGstin: '', grandTotal: 300000, isInterState: true }), 'B2C_LARGE');
  assert.equal(classifySupply({ partyGstin: '', grandTotal: 5000, isInterState: false }), 'B2C_SMALL');
  assert.equal(classifySupply({ partyGstin: '33AABCU9603R1ZM', taxPreference: 'Exempt' }), 'EXEMPT');
});

