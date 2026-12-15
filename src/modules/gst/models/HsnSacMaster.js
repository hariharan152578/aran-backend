import mongoose from 'mongoose';

const HsnSacMasterSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true },
  codeType: { type: String, enum: ['HSN', 'SAC'], default: 'HSN' },
  description: { type: String, required: true, trim: true },
  gstRate: { type: Number, required: true, default: 18, min: 0, max: 28 },
  cessRate: { type: Number, default: 0, min: 0 },
  taxPreference: {
    type: String,
    enum: ['Taxable', 'Exempt', 'Nil Rated', 'Non-GST'],
    default: 'Taxable'
  },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

export default mongoose.model('HsnSacMaster', HsnSacMasterSchema);

