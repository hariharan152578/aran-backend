import mongoose from 'mongoose';

const IncomeRecordSchema = new mongoose.Schema({
  incomeNumber: { type: String, required: true, unique: true },
  incomeDate: { type: Date, default: Date.now },
  category: {
    type: String,
    enum: ['Interest Income', 'Rental Income', 'Scrap Sale Income', 'Other Operating Income', 'Non-Operating Income'],
    default: 'Other Operating Income'
  },
  incomeAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChartOfAccount' },
  cashBankAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account' },
  amount: { type: Number, required: true, min: 0.01 },
  referenceNumber: { type: String, default: '' },
  description: { type: String, default: '' },
  journalEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
  status: { type: String, enum: ['Draft', 'Posted'], default: 'Posted' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('IncomeRecord', IncomeRecordSchema);

