import mongoose from 'mongoose';

const AccountingPeriodSchema = new mongoose.Schema({
  periodName: { type: String, required: true },
  financialYearId: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialYear', required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: { type: String, enum: ['Open', 'Locked', 'Closed'], default: 'Open' },
  lockedBy: { type: String, default: '' },
  lockedAt: { type: Date },
  reopenedBy: { type: String, default: '' },
  reopenedAt: { type: Date }
}, { timestamps: true });

export default mongoose.model('AccountingPeriod', AccountingPeriodSchema);

