import mongoose from 'mongoose';

const GstRegistrationSchema = new mongoose.Schema({
  gstin: { type: String, required: true, unique: true, uppercase: true, trim: true },
  legalName: { type: String, required: true, trim: true },
  tradeName: { type: String, default: '' },
  stateCode: { type: String, required: true, trim: true },
  stateName: { type: String, required: true, trim: true },
  registrationType: {
    type: String,
    enum: ['Regular', 'Composition', 'SEZ', 'ISD'],
    default: 'Regular'
  },
  eInvoiceEnabled: { type: Boolean, default: false },
  eWayBillThreshold: { type: Number, default: 50000 },
  filingFrequency: { type: String, enum: ['Monthly', 'Quarterly'], default: 'Monthly' },
  isDefault: { type: Boolean, default: true },
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('GstRegistration', GstRegistrationSchema);

