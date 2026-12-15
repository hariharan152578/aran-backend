import mongoose from 'mongoose';

const GstLedgerEntrySchema = new mongoose.Schema({
  entryType: {
    type: String,
    enum: ['OUTPUT_GST', 'INPUT_GST', 'RCM_LIABILITY', 'CREDIT_NOTE_ADJ', 'DEBIT_NOTE_ADJ'],
    required: true,
    index: true
  },
  sourceDocumentType: { type: String, required: true },
  sourceDocumentId: { type: String, required: true },
  documentNumber: { type: String, required: true },
  documentDate: { type: Date, default: Date.now, index: true },
  returnPeriod: { type: String, required: true, index: true }, // YYYY-MM
  partyName: { type: String, default: '' },
  partyGstin: { type: String, default: '' },
  placeOfSupply: { type: String, default: '' },
  isInterState: { type: Boolean, default: false },
  isRcm: { type: Boolean, default: false },
  supplyClassification: {
    type: String,
    enum: ['B2B', 'B2C_LARGE', 'B2C_SMALL', 'EXPORT', 'EXEMPT', 'NIL_RATED', 'NON_GST'],
    default: 'B2B'
  },
  itcEligibility: {
    type: String,
    enum: ['Eligible', 'Ineligible', 'Pending', 'Not Applicable'],
    default: 'Not Applicable'
  },
  taxableValue: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  cess: { type: Number, default: 0 },
  totalTax: { type: Number, default: 0 },
  gstr2bStatus: {
    type: String,
    enum: ['Unmatched', 'Matched', 'Mismatch', 'Missing', 'Not Applicable'],
    default: 'Not Applicable'
  },
  idempotencyKey: { type: String, unique: true, sparse: true }
}, { timestamps: true });

export default mongoose.model('GstLedgerEntry', GstLedgerEntrySchema);

