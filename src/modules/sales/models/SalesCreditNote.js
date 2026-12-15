import mongoose from 'mongoose';

const SalesCreditNoteSchema = new mongoose.Schema({
  creditNoteNumber: { type: String, required: true, unique: true },
  creditNoteDate: { type: Date, default: Date.now },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  customerName: { type: String, required: true },
  invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true },
  salesReturnId: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesReturn' },
  reason: { type: String, required: true },
  taxableValue: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  totalCreditAmount: { type: Number, required: true, min: 0.01 },
  appliedAmount: { type: Number, default: 0 },
  remainingCredit: { type: Number, default: 0 },
  status: { type: String, enum: ['Draft', 'Posted', 'Cancelled'], default: 'Draft' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('SalesCreditNote', SalesCreditNoteSchema);

