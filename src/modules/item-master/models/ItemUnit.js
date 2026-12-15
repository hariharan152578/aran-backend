import mongoose from 'mongoose';

const ItemUnitSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true },
  shortCode: { type: String, required: true, trim: true, unique: true },
  allowDecimal: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

export default mongoose.model('ItemUnit', ItemUnitSchema);

