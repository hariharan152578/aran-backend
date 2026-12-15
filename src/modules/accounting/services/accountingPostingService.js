import ChartOfAccount from '../models/ChartOfAccount.js';
import JournalEntry from '../models/JournalEntry.js';
import JournalEntryLine from '../models/JournalEntryLine.js';
import AccountingPeriod from '../models/AccountingPeriod.js';
import Account from '../../accounts/models/Account.js';

export const DEFAULT_COA = [
  { accountCode: '1001', accountName: 'Cash in Hand', accountType: 'Asset', accountGroup: 'Current Assets', normalBalance: 'Debit', isSystemAccount: true },
  { accountCode: '1002', accountName: 'Bank Accounts', accountType: 'Asset', accountGroup: 'Current Assets', normalBalance: 'Debit', isSystemAccount: true },
  { accountCode: '1100', accountName: 'Accounts Receivable', accountType: 'Asset', accountGroup: 'Current Assets', normalBalance: 'Debit', isSystemAccount: true, isControlAccount: true },
  { accountCode: '1200', accountName: 'Inventory', accountType: 'Asset', accountGroup: 'Current Assets', normalBalance: 'Debit', isSystemAccount: true },
  { accountCode: '1300', accountName: 'Input Tax Credit (GST)', accountType: 'Asset', accountGroup: 'Current Assets', normalBalance: 'Debit', isSystemAccount: true },
  { accountCode: '2001', accountName: 'Accounts Payable', accountType: 'Liability', accountGroup: 'Current Liabilities', normalBalance: 'Credit', isSystemAccount: true, isControlAccount: true },
  { accountCode: '2100', accountName: 'Output GST / Taxes Payable', accountType: 'Liability', accountGroup: 'Current Liabilities', normalBalance: 'Credit', isSystemAccount: true },
  { accountCode: '3001', accountName: "Owner's Capital", accountType: 'Equity', accountGroup: 'Equity', normalBalance: 'Credit', isSystemAccount: true },
  { accountCode: '3100', accountName: 'Retained Earnings', accountType: 'Equity', accountGroup: 'Equity', normalBalance: 'Credit', isSystemAccount: true },
  { accountCode: '4001', accountName: 'Sales Revenue', accountType: 'Income', accountGroup: 'Operating Income', normalBalance: 'Credit', isSystemAccount: true },
  { accountCode: '4002', accountName: 'Other Income', accountType: 'Income', accountGroup: 'Other Income', normalBalance: 'Credit', isSystemAccount: true },
  { accountCode: '5001', accountName: 'Raw Material Purchases', accountType: 'Expense', accountGroup: 'Cost of Goods Sold', normalBalance: 'Debit', isSystemAccount: true },
  { accountCode: '5100', accountName: 'Operating Expenses', accountType: 'Expense', accountGroup: 'Operating Expenses', normalBalance: 'Debit', isSystemAccount: true },
  { accountCode: '5200', accountName: 'Sales Returns & Discounts', accountType: 'Expense', accountGroup: 'Sales Adjustments', normalBalance: 'Debit', isSystemAccount: true }
];

export function validateBalancedLines(lines = []) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error('Journal Entry must contain at least 2 lines');
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const line of lines) {
    const d = Number(line.debitAmount || 0);
    const c = Number(line.creditAmount || 0);
    if (d < 0 || c < 0) throw new Error('Debit and credit amounts cannot be negative');
    if (d === 0 && c === 0) throw new Error('Each journal line must have a non-zero debit or credit');
    if (d > 0 && c > 0) throw new Error('A single journal line cannot have both debit and credit');
    totalDebit += d;
    totalCredit += c;
  }

  totalDebit = Number(totalDebit.toFixed(2));
  totalCredit = Number(totalCredit.toFixed(2));

  if (Math.abs(totalDebit - totalCredit) >= 0.01) {
    throw new Error(`Unbalanced Journal Entry: Total Debit (₹${totalDebit}) != Total Credit (₹${totalCredit})`);
  }

  return { totalDebit, totalCredit };
}

export async function ensureDefaultChartOfAccounts() {
  const count = await ChartOfAccount.countDocuments();
  if (count === 0) {
    await ChartOfAccount.insertMany(DEFAULT_COA, { ordered: false }).catch(() => {});
  }
  return ChartOfAccount.find({ status: 'Active' }).sort({ accountCode: 1 }).lean();
}

export async function getSystemAccountByCode(code) {
  await ensureDefaultChartOfAccounts();
  const acc = await ChartOfAccount.findOne({ accountCode: code, status: 'Active' }).lean();
  if (!acc) throw new Error(`System account ${code} not found`);
  return acc;
}

const genJournalNo = () => `JRN-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

export async function postJournalEntry({
  journalDate,
  journalType = 'General',
  referenceNumber = '',
  description = '',
  sourceModule = 'Accounting',
  sourceDocumentType = '',
  sourceDocumentId = '',
  idempotencyKey = '',
  lines = [],
  autoPost = true
}, actor = 'System') {
  if (idempotencyKey) {
    const existing = await JournalEntry.findOne({ idempotencyKey }).lean();
    if (existing) return existing;
  }

  const { totalDebit, totalCredit } = validateBalancedLines(lines);
  const jDate = journalDate ? new Date(journalDate) : new Date();

  // Check AccountingPeriod lock
  const lockedPeriod = await AccountingPeriod.findOne({
    startDate: { $lte: jDate },
    endDate: { $gte: jDate },
    status: { $in: ['Locked', 'Closed'] }
  }).lean();
  if (lockedPeriod) {
    throw new Error(`Cannot post journal into ${lockedPeriod.status} period "${lockedPeriod.periodName}"`);
  }

  // Validate accounts
  const enrichedLines = [];
  for (const l of lines) {
    const acc = await ChartOfAccount.findById(l.accountId).lean();
    if (!acc || acc.status !== 'Active') {
      throw new Error(`Account ${l.accountId} is invalid or archived`);
    }
    enrichedLines.push({
      accountId: acc._id,
      accountCode: acc.accountCode,
      accountName: acc.accountName,
      customerId: l.customerId || undefined,
      supplierId: l.supplierId || undefined,
      debitAmount: Number(Number(l.debitAmount || 0).toFixed(2)),
      creditAmount: Number(Number(l.creditAmount || 0).toFixed(2)),
      description: l.description || description,
      referenceType: sourceDocumentType,
      referenceId: String(sourceDocumentId || '')
    });
  }

  const journal = await JournalEntry.create({
    journalNumber: genJournalNo(),
    journalDate: jDate,
    journalType,
    referenceNumber,
    description,
    sourceModule,
    sourceDocumentType,
    sourceDocumentId: String(sourceDocumentId || ''),
    idempotencyKey: idempotencyKey || undefined,
    totalDebit,
    totalCredit,
    status: autoPost ? 'Posted' : 'Draft',
    postedAt: autoPost ? new Date() : undefined,
    postedBy: autoPost ? actor : '',
    createdBy: actor
  });

  await JournalEntryLine.insertMany(
    enrichedLines.map(el => ({ ...el, journalEntryId: journal._id }))
  );

  return journal;
}

export async function reverseJournalEntry(journalId, reason = 'Correction Reversal', actor = 'System') {
  const original = await JournalEntry.findById(journalId);
  if (!original) throw new Error('Journal Entry not found');
  if (original.status !== 'Posted') throw new Error('Only Posted journals can be reversed');

  const origLines = await JournalEntryLine.find({ journalEntryId: original._id }).lean();
  const reversedLines = origLines.map(l => ({
    accountId: l.accountId,
    customerId: l.customerId,
    supplierId: l.supplierId,
    debitAmount: l.creditAmount,
    creditAmount: l.debitAmount,
    description: `Reversal of ${original.journalNumber}: ${reason}`
  }));

  const revJournal = await postJournalEntry({
    journalDate: new Date(),
    journalType: 'Reversal',
    referenceNumber: original.journalNumber,
    description: `Reversal of ${original.journalNumber} (${reason})`,
    sourceModule: original.sourceModule,
    sourceDocumentType: 'JournalReversal',
    sourceDocumentId: original._id,
    idempotencyKey: `REV-${original._id}`,
    lines: reversedLines
  }, actor);

  original.status = 'Reversed';
  original.reversedByJournalId = revJournal._id;
  await original.save();

  return revJournal;
}

// ══════════════════════════════════════════════════════════════════
// CENTRALIZED SOURCE-TO-JOURNAL POSTING INTEGRATIONS
// ══════════════════════════════════════════════════════════════════

export async function postSalesInvoiceJournal(invoice, actor = 'System') {
  const total = Number(invoice.amount || 0);
  if (total <= 0) return null;

  const arAcc = await getSystemAccountByCode('1100');
  const salesAcc = await getSystemAccountByCode('4001');
  const taxAcc = await getSystemAccountByCode('2100');

  const taxAmt = Number(invoice.taxTotal || 0);
  const netSales = Number((total - taxAmt).toFixed(2));

  const lines = [
    { accountId: arAcc._id, customerId: invoice.customerId, debitAmount: total, creditAmount: 0, description: `Invoice ${invoice.invoiceNumber}` },
    { accountId: salesAcc._id, customerId: invoice.customerId, debitAmount: 0, creditAmount: netSales, description: `Sales Revenue ${invoice.invoiceNumber}` }
  ];
  if (taxAmt > 0) {
    lines.push({ accountId: taxAcc._id, debitAmount: 0, creditAmount: taxAmt, description: `Output GST ${invoice.invoiceNumber}` });
  }

  return postJournalEntry({
    journalDate: invoice.invoiceDate || invoice.createdAt,
    journalType: 'Sales',
    referenceNumber: invoice.invoiceNumber,
    description: `Sales Invoice ${invoice.invoiceNumber} — ${invoice.customerName}`,
    sourceModule: 'Sales',
    sourceDocumentType: 'Invoice',
    sourceDocumentId: invoice._id,
    idempotencyKey: `JRN-INV-${invoice._id}`,
    lines
  }, actor);
}

export async function postCustomerReceiptJournal(payment, actor = 'System') {
  const amt = Number(payment.amountReceived || payment.amountPaid || 0);
  if (amt <= 0) return null;

  const isCash = (payment.paymentMode || payment.paymentMethod || '').toLowerCase() === 'cash';
  const cashBankAcc = await getSystemAccountByCode(isCash ? '1001' : '1002');
  const arAcc = await getSystemAccountByCode('1100');

  return postJournalEntry({
    journalDate: payment.paymentDate || payment.createdAt,
    journalType: 'Receipt',
    referenceNumber: payment.paymentNumber,
    description: `Customer Receipt ${payment.paymentNumber} — ${payment.partyName}`,
    sourceModule: 'Sales',
    sourceDocumentType: 'Payment',
    sourceDocumentId: payment._id,
    idempotencyKey: `JRN-RCPT-${payment._id}`,
    lines: [
      { accountId: cashBankAcc._id, debitAmount: amt, creditAmount: 0 },
      { accountId: arAcc._id, customerId: payment.customerId, debitAmount: 0, creditAmount: amt }
    ]
  }, actor);
}

export async function postPurchaseInvoiceJournal(bill, actor = 'System') {
  const total = Number(bill.grandTotal || 0);
  if (total <= 0) return null;

  const purchaseAcc = await getSystemAccountByCode('5001');
  const inputTaxAcc = await getSystemAccountByCode('1300');
  const apAcc = await getSystemAccountByCode('2001');

  const taxAmt = Number(bill.taxTotal || 0);
  const netPurchase = Number((total - taxAmt).toFixed(2));

  const lines = [
    { accountId: purchaseAcc._id, supplierId: bill.supplierId, debitAmount: netPurchase, creditAmount: 0, description: `Purchase Bill ${bill.billNumber}` }
  ];
  if (taxAmt > 0) {
    lines.push({ accountId: inputTaxAcc._id, debitAmount: taxAmt, creditAmount: 0, description: `Input GST ${bill.billNumber}` });
  }
  lines.push({ accountId: apAcc._id, supplierId: bill.supplierId, debitAmount: 0, creditAmount: total, description: `Payable ${bill.billNumber}` });

  return postJournalEntry({
    journalDate: bill.invoiceDate || bill.createdAt,
    journalType: 'Purchase',
    referenceNumber: bill.billNumber,
    description: `Purchase Bill ${bill.billNumber} — ${bill.supplierName}`,
    sourceModule: 'Purchases',
    sourceDocumentType: 'PurchaseInvoice',
    sourceDocumentId: bill._id,
    idempotencyKey: `JRN-PBILL-${bill._id}`,
    lines
  }, actor);
}

export async function postSupplierPaymentJournal(payment, actor = 'System') {
  const amt = Number(payment.amountPaid || payment.amountReceived || 0);
  if (amt <= 0) return null;

  let isCash = (payment.paymentMode || payment.paymentMethod || '').toLowerCase() === 'cash';
  if (payment.paymentReceivedIn) {
    const raw = String(payment.paymentReceivedIn);
    const acc = await Account.findOne({
      $or: [
        ...(raw.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: raw }] : []),
        { name: raw }
      ]
    }).lean();
    if (acc) {
      isCash = acc.type === 'Cash' || (acc.name || '').toLowerCase().includes('cash');
    } else if (raw.toLowerCase().includes('cash')) {
      isCash = true;
    }
  }
  const cashBankAcc = await getSystemAccountByCode(isCash ? '1001' : '1002');
  const apAcc = await getSystemAccountByCode('2001');

  return postJournalEntry({
    journalDate: payment.paymentDate || payment.createdAt,
    journalType: 'Payment',
    referenceNumber: payment.paymentNumber,
    description: `Supplier Payment ${payment.paymentNumber} — ${payment.partyName}`,
    sourceModule: 'Purchases',
    sourceDocumentType: 'Payment',
    sourceDocumentId: payment._id,
    idempotencyKey: `JRN-SPMT-${payment._id}`,
    lines: [
      { accountId: apAcc._id, supplierId: payment.customerId, debitAmount: amt, creditAmount: 0 },
      { accountId: cashBankAcc._id, debitAmount: 0, creditAmount: amt }
    ]
  }, actor);
}

export async function postCreditNoteJournal(cn, actor = 'System') {
  const amt = Number(cn.totalCreditAmount || 0);
  if (amt <= 0) return null;

  const retAcc = await getSystemAccountByCode('5200');
  const arAcc = await getSystemAccountByCode('1100');

  return postJournalEntry({
    journalDate: cn.creditNoteDate || cn.createdAt,
    journalType: 'Credit Note',
    referenceNumber: cn.creditNoteNumber,
    description: `Credit Note ${cn.creditNoteNumber} — ${cn.customerName}`,
    sourceModule: 'Sales',
    sourceDocumentType: 'SalesCreditNote',
    sourceDocumentId: cn._id,
    idempotencyKey: `JRN-CN-${cn._id}`,
    lines: [
      { accountId: retAcc._id, customerId: cn.customerId, debitAmount: amt, creditAmount: 0 },
      { accountId: arAcc._id, customerId: cn.customerId, debitAmount: 0, creditAmount: amt }
    ]
  }, actor);
}

export async function postExpenseJournal(expense, actor = 'System') {
  const amt = Number(expense.amount || 0);
  if (amt <= 0) return null;

  await ensureDefaultChartOfAccounts();
  const expAcc = await getSystemAccountByCode('5100');
  const isCash = (expense.paymentMethod || '').toLowerCase() === 'cash';
  const cashBankAcc = await getSystemAccountByCode(isCash ? '1001' : '1002');
  if (!expAcc || !cashBankAcc) return null;

  return postJournalEntry({
    journalDate: expense.date || expense.createdAt || new Date(),
    journalType: 'Payment',
    referenceNumber: expense.expenseNumber,
    description: `Expense ${expense.expenseNumber} — ${expense.title || expense.category || 'Operating Expense'}`,
    sourceModule: 'Accounts',
    sourceDocumentType: 'Expense',
    sourceDocumentId: expense._id,
    idempotencyKey: `JRN-EXP-${expense._id}`,
    lines: [
      { accountId: expAcc._id, debitAmount: amt, creditAmount: 0, description: expense.category || 'Operating Expense' },
      { accountId: cashBankAcc._id, debitAmount: 0, creditAmount: amt, description: expense.paidFromAccount || expense.paymentMethod || 'Cash/Bank' }
    ]
  }, actor);
}

export async function postInventoryAdjustmentJournal(adjustment, totalValue, isOpening = false, actor = 'System') {
  const amt = Math.abs(Number(totalValue || 0));
  if (amt <= 0) return null;

  await ensureDefaultChartOfAccounts();
  const invAcc = await getSystemAccountByCode('1200');
  const offsetAcc = await getSystemAccountByCode(isOpening ? '3001' : '5001');
  if (!invAcc || !offsetAcc) return null;

  const isIncrease = Number(totalValue) >= 0;
  return postJournalEntry({
    journalDate: adjustment.createdAt || new Date(),
    journalType: isOpening ? 'Opening' : 'Adjustment',
    referenceNumber: adjustment.adjustmentNumber,
    description: `${isOpening ? 'Opening Stock' : 'Stock Adjustment'} ${adjustment.adjustmentNumber} — ${adjustment.reason || ''}`.trim(),
    sourceModule: 'Inventory',
    sourceDocumentType: 'StockAdjustment',
    sourceDocumentId: adjustment._id,
    idempotencyKey: `JRN-INVADJ-${adjustment._id}`,
    lines: isIncrease
      ? [
          { accountId: invAcc._id, debitAmount: amt, creditAmount: 0 },
          { accountId: offsetAcc._id, debitAmount: 0, creditAmount: amt }
        ]
      : [
          { accountId: offsetAcc._id, debitAmount: amt, creditAmount: 0 },
          { accountId: invAcc._id, debitAmount: 0, creditAmount: amt }
        ]
  }, actor);
}

