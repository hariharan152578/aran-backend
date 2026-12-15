import Account from '../models/Account.js';
import AccountTransaction from '../models/AccountTransaction.js';
import Payment from '../models/Payment.js';
import Expense from '../models/Expense.js';

/**
 * Computes live currentBalance for all Cash & Bank accounts by combining
 * openingBalance + AccountTransaction + unlinked Payment/Expense records.
 */
export async function computeAllAccountBalances() {
  let accounts = await Account.find().sort({ createdAt: 1 });

  let cashAccount = accounts.find(a => a.type === 'Cash' || a.name.toLowerCase().includes('cash'));
  if (!cashAccount) {
    cashAccount = await Account.findOne({ $or: [{ type: 'Cash' }, { name: /cash/i }] });
    if (!cashAccount) {
      cashAccount = await Account.create({
        name: 'Cash in hand',
        type: 'Cash',
        openingBalance: 0,
        asOfDate: new Date(),
        isDefault: false
      });
      accounts = await Account.find().sort({ createdAt: 1 });
    }
  }

  if (cashAccount) {
    await AccountTransaction.updateMany(
      { mode: 'Cash', accountId: { $ne: cashAccount._id } },
      { $set: { accountId: cashAccount._id, accountName: cashAccount.name } }
    );
  }

  const accountsWithBalances = await Promise.all(accounts.map(async (acc) => {
    const accObj = acc.toObject();
    const txns = await AccountTransaction.find({ accountId: acc._id });
    const referencedPaymentIds = new Set(txns.filter(t => t.referencePaymentId).map(t => String(t.referencePaymentId)));
    const referencedExpenseIds = new Set(txns.filter(t => t.referenceExpenseId).map(t => String(t.referenceExpenseId)));

    const totalTxReceived = txns.reduce((sum, t) => sum + (Number(t.receivedAmount) || 0), 0);
    const totalTxPaid = txns.reduce((sum, t) => sum + (Number(t.paidAmount) || 0), 0);

    const isCash = acc.type === 'Cash' || acc.name.toLowerCase().includes('cash');
    const accKeys = [acc.name, String(acc._id)];

    const rawPayments = await Payment.find(
      isCash
        ? { $or: [{ paymentReceivedIn: { $in: accKeys } }, { paymentMode: 'Cash' }, { paymentMethod: 'Cash' }] }
        : { paymentReceivedIn: { $in: accKeys }, paymentMode: { $ne: 'Cash' }, paymentMethod: { $ne: 'Cash' } }
    );
    const unlinkedPayments = rawPayments.filter(p => !referencedPaymentIds.has(String(p._id)));
    const totalUnlinkedPaymentsReceived = unlinkedPayments.reduce(
      (sum, p) => sum + (Number(p.amountReceived) || Number(p.amountPaid) || 0),
      0
    );

    const rawExpenses = await Expense.find(
      isCash
        ? { $or: [{ paidFromAccount: { $in: accKeys } }, { paymentMethod: 'Cash' }, { paymentMethod: acc.name }] }
        : { paidFromAccount: { $in: accKeys }, paymentMethod: { $ne: 'Cash' } }
    );
    const unlinkedExpenses = rawExpenses.filter(e => !referencedExpenseIds.has(String(e._id)));
    const totalUnlinkedExpenses = unlinkedExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    accObj.currentBalance = Number((
      (Number(acc.openingBalance) || 0) +
      totalTxReceived +
      totalUnlinkedPaymentsReceived -
      totalTxPaid -
      totalUnlinkedExpenses
    ).toFixed(2));
    return accObj;
  }));

  const totalBalance = Number(
    accountsWithBalances.reduce((sum, a) => sum + (Number(a.currentBalance) || 0), 0).toFixed(2)
  );

  return { totalBalance, accounts: accountsWithBalances };
}

