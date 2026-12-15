import mongoose from 'mongoose';

const GstReturnSchema = new mongoose.Schema({
  gstRegistrationId: { type: mongoose.Schema.Types.ObjectId, ref: 'GstRegistration', default: null },
  returnType: { type: String, enum: ['GSTR1', 'GSTR3B'], required: true },
  returnPeriod: { type: String, required: true, index: true }, // YYYY-MM
  filingStatus: {
    type: String,
    enum: ['Draft', 'Validated', 'Submitted', 'Filed'],
    default: 'Draft'
  },
  summarySnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  ackNumber: { type: String, default: '' },
  generatedBy: { type: String, default: 'System' },
  submittedAt: { type: Date },
  filedAt: { type: Date }
}, { timestamps: true });

GstReturnSchema.index({ returnType: 1, returnPeriod: 1, gstRegistrationId: 1 });

export default mongoose.model('GstReturn', GstReturnSchema);

