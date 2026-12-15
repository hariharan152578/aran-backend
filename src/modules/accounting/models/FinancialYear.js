import mongoose from 'mongoose';

const FinancialYearSchema = new mongoose.Schema({
  financialYearName: { type: String, required: true, unique: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: { type: String, enum: ['Open', 'Closed'], default: 'Open' },
  openingJournalId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
  closingJournalId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
  closedBy: { type: String, default: '' },
  closedAt: { type: Date },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('FinancialYear', FinancialYearSchema);

