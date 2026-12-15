import mongoose from 'mongoose';

const Gstr2bRecordSchema = new mongoose.Schema({
  returnPeriod: { type: String, required: true, index: true },
  supplierGstin: { type: String, required: true, uppercase: true, trim: true },
  supplierName: { type: String, default: '' },
  invoiceNumber: { type: String, required: true, trim: true },
  invoiceDate: { type: Date, required: true },
  taxableValue: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  cess: { type: Number, default: 0 },
  matchedPurchaseInvoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseInvoice', default: null },
  matchStatus: {
    type: String,
    enum: ['Pending', 'Matched', 'Mismatch', 'Missing in Books'],
    default: 'Pending'
  },
  discrepancyReason: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('Gstr2bRecord', Gstr2bRecordSchema);

