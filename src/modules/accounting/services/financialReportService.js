import ChartOfAccount from '../models/ChartOfAccount.js';
import JournalEntry from '../models/JournalEntry.js';
import JournalEntryLine from '../models/JournalEntryLine.js';
import { ensureDefaultChartOfAccounts } from './accountingPostingService.js';

export function computeClosingAccountBalance(account, periodDebit, periodCredit) {
  const openSigned = account.openingBalanceType === 'Credit'
    ? -Number(account.openingBalance || 0)
    : Number(account.openingBalance || 0);
  const net = Number((openSigned + Number(periodDebit || 0) - Number(periodCredit || 0)).toFixed(2));
  return {
    debitBalance: net >= 0 ? net : 0,
    creditBalance: net < 0 ? Math.abs(net) : 0,
    signedBalance: net
  };
}

export async function getGeneralLedger(accountId, { startDate, endDate } = {}) {
  const account = await ChartOfAccount.findById(accountId).lean();
  if (!account) throw new Error('Account not found');

  const postedIds = await JournalEntry.find({
    status: { $in: ['Posted', 'Reversed'] },
    ...(startDate || endDate ? {
      journalDate: {
        ...(startDate ? { $gte: new Date(startDate) } : {}),
        ...(endDate ? { $lte: new Date(endDate) } : {})
      }
    } : {})
  }).distinct('_id');

  const lines = await JournalEntryLine.find({
    accountId,
    journalEntryId: { $in: postedIds }
  })
    .populate('journalEntryId', 'journalNumber journalDate journalType referenceNumber description status')
    .sort({ createdAt: 1 })
    .lean();

  let running = account.openingBalanceType === 'Credit'
    ? -Number(account.openingBalance || 0)
    : Number(account.openingBalance || 0);

  const entries = lines.map(l => {
    running = Number((running + Number(l.debitAmount || 0) - Number(l.creditAmount || 0)).toFixed(2));
    return {
      date: l.journalEntryId?.journalDate || l.createdAt,
      journalNumber: l.journalEntryId?.journalNumber,
      journalType: l.journalEntryId?.journalType,
      reference: l.journalEntryId?.referenceNumber,
      description: l.description || l.journalEntryId?.description,
      debit: Number(l.debitAmount || 0),
      credit: Number(l.creditAmount || 0),
      runningBalance: running
    };
  });

  return { account, openingBalance: account.openingBalance || 0, closingBalance: running, entries };
}

export async function getTrialBalance({ startDate, endDate } = {}) {
  const accounts = await ensureDefaultChartOfAccounts();
  const postedJournals = await JournalEntry.find({
    status: { $in: ['Posted', 'Reversed'] },
    ...(startDate || endDate ? {
      journalDate: {
        ...(startDate ? { $gte: new Date(startDate) } : {}),
        ...(endDate ? { $lte: new Date(endDate) } : {})
      }
    } : {})
  }).distinct('_id');

  const agg = await JournalEntryLine.aggregate([
    { $match: { journalEntryId: { $in: postedJournals } } },
    {
      $group: {
        _id: '$accountId',
        periodDebit: { $sum: '$debitAmount' },
        periodCredit: { $sum: '$creditAmount' }
      }
    }
  ]);

  const byAcc = new Map(agg.map(a => [String(a._id), a]));
  let totalDebit = 0;
  let totalCredit = 0;

  const rows = accounts.map(acc => {
    const sums = byAcc.get(String(acc._id)) || { periodDebit: 0, periodCredit: 0 };
    const closing = computeClosingAccountBalance(acc, sums.periodDebit, sums.periodCredit);
    totalDebit += closing.debitBalance;
    totalCredit += closing.creditBalance;

    return {
      accountId: acc._id,
      accountCode: acc.accountCode,
      accountName: acc.accountName,
      accountType: acc.accountType,
      accountGroup: acc.accountGroup,
      periodDebit: Number(sums.periodDebit.toFixed(2)),
      periodCredit: Number(sums.periodCredit.toFixed(2)),
      debitBalance: closing.debitBalance,
      creditBalance: closing.creditBalance
    };
  });

  return {
    rows,
    totalDebit: Number(totalDebit.toFixed(2)),
    totalCredit: Number(totalCredit.toFixed(2)),
    isBalanced: Math.abs(totalDebit - totalCredit) < 0.01
  };
}

export async function getProfitAndLoss(params = {}) {
  const tb = await getTrialBalance(params);
  const incomeRows = tb.rows.filter(r => r.accountType === 'Income').map(r => ({
    ...r,
    netAmount: Number((r.creditBalance - r.debitBalance).toFixed(2))
  }));
  const expenseRows = tb.rows.filter(r => r.accountType === 'Expense').map(r => ({
    ...r,
    netAmount: Number((r.debitBalance - r.creditBalance).toFixed(2))
  }));

  const totalIncome = Number(incomeRows.reduce((s, r) => s + r.netAmount, 0).toFixed(2));
  const totalExpenses = Number(expenseRows.reduce((s, r) => s + r.netAmount, 0).toFixed(2));
  const netProfit = Number((totalIncome - totalExpenses).toFixed(2));

  return { incomeRows, expenseRows, totalIncome, totalExpenses, netProfit };
}

export async function getBalanceSheet(params = {}) {
  const [tb, pnl] = await Promise.all([getTrialBalance(params), getProfitAndLoss(params)]);

  const assetRows = tb.rows.filter(r => r.accountType === 'Asset').map(r => ({
    ...r,
    netAmount: Number((r.debitBalance - r.creditBalance).toFixed(2))
  }));
  const liabilityRows = tb.rows.filter(r => r.accountType === 'Liability').map(r => ({
    ...r,
    netAmount: Number((r.creditBalance - r.debitBalance).toFixed(2))
  }));
  const equityRows = tb.rows.filter(r => r.accountType === 'Equity').map(r => ({
    ...r,
    netAmount: Number((r.creditBalance - r.debitBalance).toFixed(2))
  }));

  const totalAssets = Number(assetRows.reduce((s, r) => s + r.netAmount, 0).toFixed(2));
  const totalLiabilities = Number(liabilityRows.reduce((s, r) => s + r.netAmount, 0).toFixed(2));
  const baseEquity = Number(equityRows.reduce((s, r) => s + r.netAmount, 0).toFixed(2));
  const totalEquity = Number((baseEquity + pnl.netProfit).toFixed(2));

  return {
    assetRows,
    liabilityRows,
    equityRows,
    currentYearProfitLoss: pnl.netProfit,
    totalAssets,
    totalLiabilities,
    totalEquity,
    totalLiabilitiesAndEquity: Number((totalLiabilities + totalEquity).toFixed(2)),
    isReconciled: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.01
  };
}

