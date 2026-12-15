import mongoose from 'mongoose';

const GstTaxRateSchema = new mongoose.Schema({
  taxCode: { type: String, required: true, unique: true, uppercase: true, trim: true },
  taxName: { type: String, required: true, trim: true },
  taxCategory: {
    type: String,
    enum: ['Taxable', 'Nil Rated', 'Exempt', 'Non-GST', 'Zero Rated', 'Reverse Charge'],
    default: 'Taxable'
  },
  totalRate: { type: Number, required: true, min: 0, max: 28 },
  cgstRate: { type: Number, default: 0, min: 0 },
  sgstRate: { type: Number, default: 0, min: 0 },
  igstRate: { type: Number, default: 0, min: 0 },
  cessRate: { type: Number, default: 0, min: 0 },
  effectiveFrom: { type: Date, default: () => new Date('2017-07-01') },
  effectiveTo: { type: Date, default: null },
  status: { type: String, enum: ['Active', 'Archived'], default: 'Active' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('GstTaxRate', GstTaxRateSchema);

