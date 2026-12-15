import mongoose from 'mongoose';

const BankStatementLineSchema = new mongoose.Schema({
  transactionDate: { type: Date, required: true },
  description: { type: String, default: '' },
  referenceNumber: { type: String, default: '' },
  debit: { type: Number, default: 0 },
  credit: { type: Number, default: 0 },
  runningBalance: { type: Number, default: 0 },
  matched: { type: Boolean, default: false },
  matchedJournalId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' }
});

const BankReconciliationSchema = new mongoose.Schema({
  reconciliationNumber: { type: String, required: true, unique: true },
  bankAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true },
  bankAccountName: { type: String, default: '' },
  statementStartDate: { type: Date },
  statementEndDate: { type: Date },
  statementLines: [BankStatementLineSchema],
  matchedCount: { type: Number, default: 0 },
  unmatchedCount: { type: Number, default: 0 },
  status: { type: String, enum: ['In Progress', 'Completed'], default: 'In Progress' },
  completedAt: { type: Date },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('BankReconciliation', BankReconciliationSchema);

