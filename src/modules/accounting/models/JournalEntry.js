import mongoose from 'mongoose';

const JournalEntrySchema = new mongoose.Schema({
  journalNumber: { type: String, required: true, unique: true },
  journalDate: { type: Date, default: Date.now, index: true },
  financialYearId: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialYear' },
  accountingPeriodId: { type: mongoose.Schema.Types.ObjectId, ref: 'AccountingPeriod' },
  journalType: {
    type: String,
    enum: [
      'General',
      'Sales',
      'Purchase',
      'Receipt',
      'Payment',
      'Contra',
      'Credit Note',
      'Debit Note',
      'Opening',
      'Closing',
      'Adjustment',
      'Reversal'
    ],
    default: 'General'
  },
  referenceNumber: { type: String, default: '' },
  description: { type: String, default: '' },
  sourceModule: { type: String, default: 'Accounting' },
  sourceDocumentType: { type: String, default: '' },
  sourceDocumentId: { type: String, default: '' },
  idempotencyKey: { type: String, unique: true, sparse: true },
  totalDebit: { type: Number, required: true, default: 0 },
  totalCredit: { type: Number, required: true, default: 0 },
  status: { type: String, enum: ['Draft', 'Approved', 'Posted', 'Reversed'], default: 'Draft', index: true },
  postedAt: { type: Date },
  postedBy: { type: String, default: '' },
  reversalOfJournalId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
  reversedByJournalId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('JournalEntry', JournalEntrySchema);

