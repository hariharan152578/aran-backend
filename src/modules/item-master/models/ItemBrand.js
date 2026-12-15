import mongoose from 'mongoose';

const ItemBrandSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true },
  description: { type: String, default: '' },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

export default mongoose.model('ItemBrand', ItemBrandSchema);

