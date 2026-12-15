import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateConditions } from '../services/conditionEvaluator.js';
import {
  isSafeWebhookUrl,
  signWebhookPayload,
  verifyWebhookSignature
} from '../services/webhookSecurity.js';

test('evaluateConditions handles AND/OR logic and numeric/string operators', () => {
  const payload = { amount: 25000, status: 'Posted', customer: { tier: 'VIP' } };
  assert.equal(evaluateConditions(payload, [
    { field: 'amount', operator: 'gt', value: 10000 },
    { field: 'customer.tier', operator: 'equals', value: 'VIP' }
  ], 'AND'), true);

  assert.equal(evaluateConditions(payload, [
    { field: 'amount', operator: 'lt', value: 1000 },
    { field: 'status', operator: 'contains', value: 'post' }
  ], 'AND'), false);

  assert.equal(evaluateConditions(payload, [
    { field: 'amount', operator: 'lt', value: 1000 },
    { field: 'status', operator: 'contains', value: 'post' }
  ], 'OR'), true);
});

test('isSafeWebhookUrl blocks SSRF private/loopback/metadata/http URLs and allows public HTTPS', () => {
  assert.equal(isSafeWebhookUrl('https://hooks.example.com/erp'), true);
  assert.equal(isSafeWebhookUrl('http://hooks.example.com/erp'), false);
  assert.equal(isSafeWebhookUrl('https://localhost/hook'), false);
  assert.equal(isSafeWebhookUrl('https://127.0.0.1/hook'), false);
  assert.equal(isSafeWebhookUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeWebhookUrl('https://192.168.1.50/hook'), false);
  assert.equal(isSafeWebhookUrl('https://10.0.0.5/hook'), false);
});

test('signWebhookPayload and verifyWebhookSignature validate HMAC-SHA256 signatures', () => {
  const payload = { event: 'sales.invoice.created', amount: 11800 };
  const secret = 'whsec_test_secret_123';
  const sig = signWebhookPayload(payload, secret);
  assert.equal(verifyWebhookSignature(payload, secret, sig), true);
  assert.equal(verifyWebhookSignature(payload, 'wrong_secret', sig), false);
  assert.equal(verifyWebhookSignature(payload, secret, 'bad_sig'), false);
});

