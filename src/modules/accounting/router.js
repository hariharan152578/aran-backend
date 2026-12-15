import express from 'express';
import ChartOfAccount from './models/ChartOfAccount.js';
import FinancialYear from './models/FinancialYear.js';
import AccountingPeriod from './models/AccountingPeriod.js';
import JournalEntry from './models/JournalEntry.js';
import JournalEntryLine from './models/JournalEntryLine.js';
import BankReconciliation from './models/BankReconciliation.js';
import IncomeRecord from './models/IncomeRecord.js';
import Account from '../accounts/models/Account.js';
import AccountTransaction from '../accounts/models/AccountTransaction.js';
import { computeAllAccountBalances } from '../accounts/services/cashBankService.js';
import Expense from '../accounts/models/Expense.js';
import Invoice from '../accounts/models/Invoice.js';
import {
  attachAccountingUser,
  requireAccountingRole,
  logAccountingAudit
} from './middleware/accountingAuth.js';
import {
  ensureDefaultChartOfAccounts,
  getSystemAccountByCode,
  postJournalEntry,
  reverseJournalEntry
} from './services/accountingPostingService.js';
import {
  getGeneralLedger,
  getTrialBalance,
  getProfitAndLoss,
  getBalanceSheet
} from './services/financialReportService.js';

const router = express.Router();
router.use(attachAccountingUser);

const getActor = (req) => req?.user?.name || req?.user?.username || req?.body?.createdBy || 'Admin';

// 1. Dashboard
router.get('/dashboard', async (req, res) => {
  try {
    await ensureDefaultChartOfAccounts();
    const [pnl, bs, cashBankSummary, latestJournals] = await Promise.all([
      getProfitAndLoss(),
      getBalanceSheet(),
      computeAllAccountBalances(),
      JournalEntry.find({}).sort({ journalDate: -1, createdAt: -1 }).limit(10).lean()
    ]);

    const receivableRow = bs.assetRows.find(r => r.accountCode === '1100');
    const payableRow = bs.liabilityRows.find(r => r.accountCode === '2001');
    const totalCashBank = cashBankSummary.totalBalance;
    const cashAccounts = cashBankSummary.accounts;

    res.json({
      totalIncome: pnl.totalIncome,
      totalExpenses: pnl.totalExpenses,
      netProfit: pnl.netProfit,
      totalReceivables: receivableRow?.netAmount || 0,
      totalPayables: payableRow?.netAmount || 0,
      totalCashBank,
      cashAccounts,
      latestJournals,
      isBalanceSheetReconciled: bs.isReconciled
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Chart of Accounts
router.get('/accounts', async (req, res) => {
  try {
    await ensureDefaultChartOfAccounts();
    const filter = {};
    if (req.query.accountType) filter.accountType = req.query.accountType;
    if (req.query.status) filter.status = req.query.status;
    const accounts = await ChartOfAccount.find(filter).sort({ accountCode: 1 }).lean();
    res.json(accounts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/accounts/tree', async (req, res) => {
  try {
    const accounts = await ensureDefaultChartOfAccounts();
    const grouped = {};
    for (const acc of accounts) {
      if (!grouped[acc.accountType]) grouped[acc.accountType] = [];
      grouped[acc.accountType].push(acc);
    }
    res.json(grouped);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/accounts', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const {
      accountCode, accountName, accountType, accountGroup,
      parentAccountId, linkedCashBankAccountId, normalBalance,
      description, openingBalance, openingBalanceType, allowManualPosting
    } = req.body;
    if (!accountCode || !accountName || !accountType) {
      return res.status(400).json({ error: 'accountCode, accountName, and accountType are required' });
    }
    const defaultNormal = ['Asset', 'Expense'].includes(accountType) ? 'Debit' : 'Credit';
    const created = await ChartOfAccount.create({
      accountCode: String(accountCode).trim(),
      accountName: String(accountName).trim(),
      accountType,
      accountGroup: accountGroup || `${accountType}s`,
      parentAccountId: parentAccountId || null,
      linkedCashBankAccountId: linkedCashBankAccountId || null,
      normalBalance: normalBalance || defaultNormal,
      description: description || '',
      openingBalance: Number(openingBalance || 0),
      openingBalanceType: openingBalanceType || defaultNormal,
      allowManualPosting: allowManualPosting !== false,
      createdBy: getActor(req)
    });
    await logAccountingAudit('CREATE_COA_ACCOUNT', `${created.accountCode} - ${created.accountName}`, req);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/accounts/:id', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const acc = await ChartOfAccount.findById(req.params.id);
    if (!acc) return res.status(404).json({ error: 'Account not found' });
    const updatable = ['accountName', 'accountGroup', 'description', 'openingBalance', 'openingBalanceType', 'allowManualPosting', 'status'];
    for (const key of updatable) {
      if (req.body[key] !== undefined) acc[key] = req.body[key];
    }
    await acc.save();
    await logAccountingAudit('UPDATE_COA_ACCOUNT', `${acc.accountCode} - ${acc.accountName}`, req);
    res.json(acc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/accounts/:id/archive', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const acc = await ChartOfAccount.findById(req.params.id);
    if (!acc) return res.status(404).json({ error: 'Account not found' });
    if (acc.isSystemAccount) return res.status(400).json({ error: 'System accounts cannot be archived' });
    const lineCount = await JournalEntryLine.countDocuments({ accountId: acc._id });
    if (lineCount > 0) return res.status(400).json({ error: 'Cannot archive account with posted journal entries' });
    acc.status = 'Archived';
    await acc.save();
    await logAccountingAudit('ARCHIVE_COA_ACCOUNT', acc.accountCode, req);
    res.json(acc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/accounts/:id/ledger', async (req, res) => {
  try {
    const data = await getGeneralLedger(req.params.id, {
      startDate: req.query.startDate,
      endDate: req.query.endDate
    });
    res.json(data);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// 3. Financial Years & Accounting Periods
router.get('/financial-years', async (req, res) => {
  try {
    const years = await FinancialYear.find({}).sort({ startDate: -1 }).lean();
    res.json(years);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/financial-years', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const { financialYearName, startDate, endDate } = req.body;
    if (!financialYearName || !startDate || !endDate) {
      return res.status(400).json({ error: 'financialYearName, startDate, and endDate are required' });
    }
    const fy = await FinancialYear.create({
      financialYearName,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      createdBy: getActor(req)
    });
    await logAccountingAudit('CREATE_FINANCIAL_YEAR', fy.financialYearName, req);
    res.status(201).json(fy);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/financial-years/:id/close', requireAccountingRole('Admin', 'SuperAdmin'), async (req, res) => {
  try {
    const fy = await FinancialYear.findById(req.params.id);
    if (!fy) return res.status(404).json({ error: 'Financial year not found' });
    if (fy.status === 'Closed') return res.status(400).json({ error: 'Financial year is already closed' });
    fy.status = 'Closed';
    fy.closedBy = getActor(req);
    fy.closedAt = new Date();
    await fy.save();
    await AccountingPeriod.updateMany({ financialYearId: fy._id }, { status: 'Closed' });
    await logAccountingAudit('CLOSE_FINANCIAL_YEAR', fy.financialYearName, req);
    res.json(fy);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/periods', async (req, res) => {
  try {
    const filter = req.query.financialYearId ? { financialYearId: req.query.financialYearId } : {};
    const periods = await AccountingPeriod.find(filter).sort({ startDate: 1 }).lean();
    res.json(periods);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/periods', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const { periodName, financialYearId, startDate, endDate } = req.body;
    if (!periodName || !financialYearId || !startDate || !endDate) {
      return res.status(400).json({ error: 'periodName, financialYearId, startDate, and endDate are required' });
    }
    const period = await AccountingPeriod.create({
      periodName,
      financialYearId,
      startDate: new Date(startDate),
      endDate: new Date(endDate)
    });
    res.status(201).json(period);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/periods/:id/lock', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const period = await AccountingPeriod.findById(req.params.id);
    if (!period) return res.status(404).json({ error: 'Period not found' });
    period.status = 'Locked';
    period.lockedBy = getActor(req);
    period.lockedAt = new Date();
    await period.save();
    await logAccountingAudit('LOCK_PERIOD', period.periodName, req);
    res.json(period);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/periods/:id/unlock', requireAccountingRole('Admin', 'SuperAdmin'), async (req, res) => {
  try {
    const period = await AccountingPeriod.findById(req.params.id);
    if (!period) return res.status(404).json({ error: 'Period not found' });
    period.status = 'Open';
    period.reopenedBy = getActor(req);
    period.reopenedAt = new Date();
    await period.save();
    await logAccountingAudit('UNLOCK_PERIOD', period.periodName, req);
    res.json(period);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 4. Journal Entries
router.get('/journals', async (req, res) => {
  try {
    const filter = {};
    if (req.query.journalType) filter.journalType = req.query.journalType;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.sourceModule) filter.sourceModule = req.query.sourceModule;
    const journals = await JournalEntry.find(filter).sort({ journalDate: -1, createdAt: -1 }).limit(200).lean();
    res.json(journals);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/journals/:id/lines', async (req, res) => {
  try {
    const [journal, lines] = await Promise.all([
      JournalEntry.findById(req.params.id).lean(),
      JournalEntryLine.find({ journalEntryId: req.params.id }).lean()
    ]);
    if (!journal) return res.status(404).json({ error: 'Journal not found' });
    res.json({ journal, lines });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/journals', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const actor = getActor(req);
    const journal = await postJournalEntry({
      journalDate: req.body.journalDate,
      journalType: req.body.journalType || 'General',
      referenceNumber: req.body.referenceNumber || '',
      description: req.body.description || 'Manual Journal Entry',
      sourceModule: 'Accounting',
      sourceDocumentType: 'ManualJournal',
      lines: req.body.lines || []
    }, actor);
    await logAccountingAudit('POST_JOURNAL', `${journal.journalNumber} (${journal.totalDebit})`, req);
    res.status(201).json(journal);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/journals/:id/reverse', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const reversal = await reverseJournalEntry(req.params.id, req.body?.reason, getActor(req));
    await logAccountingAudit('REVERSE_JOURNAL', `${req.params.id} -> ${reversal.journalNumber}`, req);
    res.status(201).json(reversal);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 5. General Ledger
router.get('/ledger/:accountId', async (req, res) => {
  try {
    const data = await getGeneralLedger(req.params.accountId, {
      startDate: req.query.startDate,
      endDate: req.query.endDate
    });
    res.json(data);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// 6. Receivables & Payables Ageing
function buildAgeingBuckets(docs, dateField = 'dueDate', amountField = 'outstandingAmount') {
  const now = new Date();
  const buckets = { current: 0, days0_30: 0, days31_60: 0, days61_90: 0, days90Plus: 0, total: 0 };
  for (const doc of docs) {
    const amt = Number(doc[amountField] ?? doc.balanceDue ?? 0);
    if (amt <= 0) continue;
    const due = new Date(doc[dateField] || doc.invoiceDate || doc.createdAt);
    const diffDays = Math.floor((now - due) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) buckets.current += amt;
    else if (diffDays <= 30) buckets.days0_30 += amt;
    else if (diffDays <= 60) buckets.days31_60 += amt;
    else if (diffDays <= 90) buckets.days61_90 += amt;
    else buckets.days90Plus += amt;
    buckets.total += amt;
  }
  return Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, Number(v.toFixed(2))]));
}

router.get('/receivables', async (req, res) => {
  try {
    const invoices = await Invoice.find({ status: { $nin: ['Cancelled', 'Reversed', 'Paid'] } })
      .populate('customerId', 'name mobile email')
      .sort({ dueDate: 1 })
      .lean();
    res.json({ invoices, ageing: buildAgeingBuckets(invoices, 'dueDate', 'outstandingAmount') });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/receivables/ageing', async (req, res) => {
  try {
    const invoices = await Invoice.find({ status: { $nin: ['Cancelled', 'Reversed', 'Paid'] } }).lean();
    res.json(buildAgeingBuckets(invoices, 'dueDate', 'outstandingAmount'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/payables', async (req, res) => {
  try {
    const apAcc = await getSystemAccountByCode('2001');
    const lines = apAcc ? await JournalEntryLine.find({ accountId: apAcc._id }).populate('supplierId', 'name mobile').lean() : [];
    const totalCredit = lines.reduce((s, l) => s + Number(l.creditAmount || 0), 0);
    const totalDebit = lines.reduce((s, l) => s + Number(l.debitAmount || 0), 0);
    res.json({
      totalPayable: Number((totalCredit - totalDebit).toFixed(2)),
      entriesCount: lines.length,
      lines: lines.slice(-50)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/payables/ageing', async (req, res) => {
  try {
    const apAcc = await getSystemAccountByCode('2001');
    const lines = apAcc ? await JournalEntryLine.find({ accountId: apAcc._id }).lean() : [];
    const totalCredit = lines.reduce((s, l) => s + Number(l.creditAmount || 0), 0);
    const totalDebit = lines.reduce((s, l) => s + Number(l.debitAmount || 0), 0);
    const total = Number((totalCredit - totalDebit).toFixed(2));
    res.json({ current: total, days0_30: 0, days31_60: 0, days61_90: 0, days90Plus: 0, total });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Cash & Bank Transfers, Income & Expenses
router.get('/cash-bank/transfers', async (req, res) => {
  try {
    const transfers = await JournalEntry.find({ journalType: 'Contra' }).sort({ journalDate: -1 }).limit(100).lean();
    res.json(transfers);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cash-bank/transfers', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const { fromAccountId, toAccountId, amount, referenceNumber, description, transferDate } = req.body;
    const amt = Number(amount);
    if (!fromAccountId || !toAccountId || fromAccountId === toAccountId || !(amt > 0)) {
      return res.status(400).json({ error: 'Valid distinct fromAccountId, toAccountId, and positive amount are required' });
    }
    const { accounts: liveAccounts } = await computeAllAccountBalances();
    const fromLive = liveAccounts.find(a => String(a._id) === String(fromAccountId));
    const toLive = liveAccounts.find(a => String(a._id) === String(toAccountId));
    if (!fromLive || !toLive) return res.status(404).json({ error: 'Source or destination account not found' });
    const fromBal = Number(fromLive.currentBalance ?? 0);
    if (fromBal < amt) return res.status(400).json({ error: 'Insufficient balance in source account' });

    const txnNo = referenceNumber || `TRF-${Date.now().toString().slice(-6)}`;
    const trfDate = transferDate ? new Date(transferDate) : new Date();
    const cashCoa = await getSystemAccountByCode('1001');
    const bankCoa = await getSystemAccountByCode('1002');
    const fromCoaId = fromLive.type === 'Cash' ? cashCoa._id : bankCoa._id;
    const toCoaId = toLive.type === 'Cash' ? cashCoa._id : bankCoa._id;

    const journal = await postJournalEntry({
      journalDate: trfDate,
      journalType: 'Contra',
      referenceNumber: txnNo,
      description: description || `Transfer ${fromLive.name} -> ${toLive.name}`,
      sourceModule: 'Accounting',
      sourceDocumentType: 'CashBankTransfer',
      lines: [
        { accountId: toCoaId, debitAmount: amt, creditAmount: 0, description: `Transfer in: ${toLive.name}` },
        { accountId: fromCoaId, debitAmount: 0, creditAmount: amt, description: `Transfer out: ${fromLive.name}` }
      ]
    }, getActor(req));

    await Promise.all([
      AccountTransaction.create({
        accountId: fromLive._id,
        accountName: fromLive.name,
        date: trfDate,
        type: 'Transfer Out',
        txnNo: journal.journalNumber,
        partyName: `To: ${toLive.name}`,
        mode: 'Bank Transfer',
        paidAmount: amt,
        transferToAccountId: toLive._id,
        transferToAccountName: toLive.name,
        remarks: journal.description
      }),
      AccountTransaction.create({
        accountId: toLive._id,
        accountName: toLive.name,
        date: trfDate,
        type: 'Transfer In',
        txnNo: journal.journalNumber,
        partyName: `From: ${fromLive.name}`,
        mode: 'Bank Transfer',
        receivedAmount: amt,
        transferToAccountId: fromLive._id,
        transferToAccountName: fromLive.name,
        remarks: journal.description
      })
    ]);

    await logAccountingAudit('CASH_BANK_TRANSFER', `${fromLive.name} -> ${toLive.name}: ${amt}`, req);
    res.status(201).json({ journal, fromAccount: fromLive, toAccount: toLive });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/income', async (req, res) => {
  try {
    const records = await IncomeRecord.find({}).sort({ incomeDate: -1 }).limit(100).lean();
    res.json(records);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/income', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const { category, incomeAccountId, cashBankAccountId, amount, referenceNumber, description, incomeDate } = req.body;
    const amt = Number(amount);
    if (!(amt > 0)) return res.status(400).json({ error: 'Positive amount is required' });

    const defaultIncCoa = await getSystemAccountByCode('4002');
    const bankCoa = await getSystemAccountByCode('1002');
    const incAccId = incomeAccountId || defaultIncCoa._id;

    const journal = await postJournalEntry({
      journalDate: incomeDate || new Date(),
      journalType: 'Receipt',
      referenceNumber: referenceNumber || '',
      description: description || `Income (${category || 'Other Operating Income'})`,
      sourceModule: 'Accounting',
      sourceDocumentType: 'IncomeRecord',
      lines: [
        { accountId: bankCoa._id, debitAmount: amt, creditAmount: 0, description: 'Income received' },
        { accountId: incAccId, debitAmount: 0, creditAmount: amt, description: category || 'Other Income' }
      ]
    }, getActor(req));

    if (cashBankAccountId) {
      await Account.findByIdAndUpdate(cashBankAccountId, { $inc: { balance: amt } });
    }

    const record = await IncomeRecord.create({
      incomeNumber: `INC-${Date.now()}`,
      incomeDate: incomeDate || new Date(),
      category: category || 'Other Operating Income',
      incomeAccountId: incAccId,
      cashBankAccountId: cashBankAccountId || null,
      amount: amt,
      referenceNumber: referenceNumber || '',
      description: description || '',
      journalEntryId: journal._id,
      createdBy: getActor(req)
    });

    await logAccountingAudit('RECORD_INCOME', `${record.incomeNumber}: ${amt}`, req);
    res.status(201).json(record);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/expenses', async (req, res) => {
  try {
    const expenses = await Expense.find({}).sort({ date: -1 }).limit(100).lean();
    res.json(expenses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/expenses', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const { category, amount, accountId, expenseAccountId, notes, date } = req.body;
    const amt = Number(amount);
    if (!category || !(amt > 0)) return res.status(400).json({ error: 'category and positive amount are required' });

    const defaultExpCoa = await getSystemAccountByCode('5100');
    const cashCoa = await getSystemAccountByCode('1001');
    const expCoaId = expenseAccountId || defaultExpCoa._id;

    const journal = await postJournalEntry({
      journalDate: date || new Date(),
      journalType: 'Payment',
      description: notes || `Expense: ${category}`,
      sourceModule: 'Accounting',
      sourceDocumentType: 'Expense',
      lines: [
        { accountId: expCoaId, debitAmount: amt, creditAmount: 0, description: category },
        { accountId: cashCoa._id, debitAmount: 0, creditAmount: amt, description: 'Expense paid' }
      ]
    }, getActor(req));

    if (accountId) {
      await Account.findByIdAndUpdate(accountId, { $inc: { balance: -amt } });
    }

    const expense = await Expense.create({
      category,
      amount: amt,
      accountId: accountId || undefined,
      expenseAccountId: expCoaId,
      journalEntryId: journal._id,
      approvalStatus: 'Approved',
      date: date || new Date(),
      notes: notes || '',
      createdBy: getActor(req)
    });

    await logAccountingAudit('RECORD_EXPENSE', `${category}: ${amt}`, req);
    res.status(201).json(expense);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 8. Bank Reconciliation
router.get('/bank-reconciliation', async (req, res) => {
  try {
    const list = await BankReconciliation.find({}).sort({ createdAt: -1 }).limit(50).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/bank-reconciliation/import', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const { bankAccountId, statementLines = [] } = req.body;
    if (!bankAccountId || !Array.isArray(statementLines) || statementLines.length === 0) {
      return res.status(400).json({ error: 'bankAccountId and non-empty statementLines are required' });
    }
    const bankAcc = await Account.findById(bankAccountId).lean();
    if (!bankAcc) return res.status(404).json({ error: 'Bank account not found' });

    const normalized = statementLines.map(l => ({
      transactionDate: new Date(l.transactionDate || Date.now()),
      description: l.description || '',
      referenceNumber: l.referenceNumber || '',
      debit: Number(l.debit || 0),
      credit: Number(l.credit || 0),
      runningBalance: Number(l.runningBalance || 0),
      matched: false
    }));

    const rec = await BankReconciliation.create({
      reconciliationNumber: `BRS-${Date.now()}`,
      bankAccountId,
      bankAccountName: bankAcc.name,
      statementStartDate: normalized[0]?.transactionDate,
      statementEndDate: normalized[normalized.length - 1]?.transactionDate,
      statementLines: normalized,
      matchedCount: 0,
      unmatchedCount: normalized.length,
      createdBy: getActor(req)
    });

    await logAccountingAudit('IMPORT_BANK_STATEMENT', `${rec.reconciliationNumber} (${normalized.length} lines)`, req);
    res.status(201).json(rec);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/bank-reconciliation/:id/match', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const { lineId, journalId } = req.body;
    const rec = await BankReconciliation.findById(req.params.id);
    if (!rec) return res.status(404).json({ error: 'Reconciliation not found' });
    const line = rec.statementLines.id(lineId);
    if (!line) return res.status(404).json({ error: 'Statement line not found' });

    line.matched = true;
    line.matchedJournalId = journalId || null;
    rec.matchedCount = rec.statementLines.filter(l => l.matched).length;
    rec.unmatchedCount = rec.statementLines.length - rec.matchedCount;
    await rec.save();
    res.json(rec);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/bank-reconciliation/:id/complete', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const rec = await BankReconciliation.findById(req.params.id);
    if (!rec) return res.status(404).json({ error: 'Reconciliation not found' });
    rec.status = 'Completed';
    rec.completedAt = new Date();
    await rec.save();
    await logAccountingAudit('COMPLETE_BANK_RECONCILIATION', rec.reconciliationNumber, req);
    res.json(rec);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 9. Financial Reports
router.get('/reports/trial-balance', async (req, res) => {
  try {
    const data = await getTrialBalance({ startDate: req.query.startDate, endDate: req.query.endDate });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/reports/profit-loss', async (req, res) => {
  try {
    const data = await getProfitAndLoss({ startDate: req.query.startDate, endDate: req.query.endDate });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/reports/balance-sheet', async (req, res) => {
  try {
    const data = await getBalanceSheet({ startDate: req.query.startDate, endDate: req.query.endDate });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/reports/cash-flow', async (req, res) => {
  try {
    const [pnl, cashCoa, bankCoa] = await Promise.all([
      getProfitAndLoss({ startDate: req.query.startDate, endDate: req.query.endDate }),
      getSystemAccountByCode('1001'),
      getSystemAccountByCode('1002')
    ]);
    const cashIds = [cashCoa?._id, bankCoa?._id].filter(Boolean);
    const lines = await JournalEntryLine.find({ accountId: { $in: cashIds } }).lean();
    const cashInflow = Number(lines.reduce((s, l) => s + Number(l.debitAmount || 0), 0).toFixed(2));
    const cashOutflow = Number(lines.reduce((s, l) => s + Number(l.creditAmount || 0), 0).toFixed(2));
    res.json({
      operatingNetProfit: pnl.netProfit,
      cashInflow,
      cashOutflow,
      netCashFlow: Number((cashInflow - cashOutflow).toFixed(2))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
