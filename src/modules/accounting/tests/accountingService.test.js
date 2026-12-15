import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBalancedLines } from '../services/accountingPostingService.js';
import { computeClosingAccountBalance } from '../services/financialReportService.js';

test('validateBalancedLines accepts balanced double-entry lines', () => {
  const result = validateBalancedLines([
    { accountId: 'acc1', debitAmount: 1500.5, creditAmount: 0 },
    { accountId: 'acc2', debitAmount: 0, creditAmount: 1500.5 }
  ]);
  assert.equal(result.totalDebit, 1500.5);
  assert.equal(result.totalCredit, 1500.5);
});

test('validateBalancedLines rejects fewer than 2 lines', () => {
  assert.throws(
    () => validateBalancedLines([{ accountId: 'acc1', debitAmount: 100, creditAmount: 0 }]),
    /at least 2 lines/i
  );
});

test('validateBalancedLines rejects unbalanced lines', () => {
  assert.throws(
    () => validateBalancedLines([
      { accountId: 'acc1', debitAmount: 1000, creditAmount: 0 },
      { accountId: 'acc2', debitAmount: 0, creditAmount: 950 }
    ]),
    /Unbalanced journal/i
  );
});

test('validateBalancedLines rejects negative amounts, zero lines, or dual debit/credit', () => {
  assert.throws(
    () => validateBalancedLines([
      { accountId: 'acc1', debitAmount: 0, creditAmount: 0 },
      { accountId: 'acc2', debitAmount: 0, creditAmount: 100 }
    ]),
    /non-zero/i
  );
  assert.throws(
    () => validateBalancedLines([
      { accountId: 'acc1', debitAmount: -50, creditAmount: 0 },
      { accountId: 'acc2', debitAmount: 0, creditAmount: -50 }
    ]),
    /negative/i
  );
  assert.throws(
    () => validateBalancedLines([
      { accountId: 'acc1', debitAmount: 50, creditAmount: 50 },
      { accountId: 'acc2', debitAmount: 0, creditAmount: 100 }
    ]),
    /both debit and credit/i
  );
});

test('computeClosingAccountBalance handles debit and credit opening balances', () => {
  const debitAcc = computeClosingAccountBalance(
    { openingBalance: 500, openingBalanceType: 'Debit' },
    300,
    200
  );
  assert.equal(debitAcc.debitBalance, 600);
  assert.equal(debitAcc.creditBalance, 0);
  assert.equal(debitAcc.signedBalance, 600);

  const creditAcc = computeClosingAccountBalance(
    { openingBalance: 1000, openingBalanceType: 'Credit' },
    250,
    500
  );
  assert.equal(creditAcc.debitBalance, 0);
  assert.equal(creditAcc.creditBalance, 1250);
  assert.equal(creditAcc.signedBalance, -1250);
});
