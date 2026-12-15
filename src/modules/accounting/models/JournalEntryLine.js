import mongoose from 'mongoose';

const JournalEntryLineSchema = new mongoose.Schema({
  journalEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry', required: true, index: true },
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChartOfAccount', required: true, index: true },
  accountCode: { type: String, default: '' },
  accountName: { type: String, default: '' },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  debitAmount: { type: Number, default: 0, min: 0 },
  creditAmount: { type: Number, default: 0, min: 0 },
  description: { type: String, default: '' },
  referenceType: { type: String, default: '' },
  referenceId: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('JournalEntryLine', JournalEntryLineSchema);

