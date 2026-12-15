import mongoose from 'mongoose';

const BomItemMappingSchema = new mongoose.Schema({
  templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'Template' },
  templateBomId: { type: mongoose.Schema.Types.ObjectId, ref: 'TemplateBom' },
  materialName: { type: String, required: true, trim: true, index: true },
  bomCategory: { type: String, default: 'Profiles' },
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  unitConversionFactor: { type: Number, default: 1 },
  isStockTracked: { type: Boolean, default: true },
  notes: { type: String, default: '' }
}, { timestamps: true });

BomItemMappingSchema.index({ materialName: 1, templateId: 1 });

export default mongoose.model('BomItemMapping', BomItemMappingSchema);

