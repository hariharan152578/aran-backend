import mongoose from 'mongoose';

const ChartOfAccountSchema = new mongoose.Schema({
  accountCode: { type: String, required: true, unique: true, trim: true },
  accountName: { type: String, required: true, trim: true },
  accountType: {
    type: String,
    enum: ['Asset', 'Liability', 'Equity', 'Income', 'Expense'],
    required: true,
    index: true
  },
  accountGroup: { type: String, default: 'Current Assets' },
  parentAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChartOfAccount', default: null },
  linkedCashBankAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
  normalBalance: { type: String, enum: ['Debit', 'Credit'], required: true },
  description: { type: String, default: '' },
  openingBalance: { type: Number, default: 0 },
  openingBalanceType: { type: String, enum: ['Debit', 'Credit'], default: 'Debit' },
  isSystemAccount: { type: Boolean, default: false },
  isControlAccount: { type: Boolean, default: false },
  allowManualPosting: { type: Boolean, default: true },
  status: { type: String, enum: ['Active', 'Archived'], default: 'Active' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('ChartOfAccount', ChartOfAccountSchema);

