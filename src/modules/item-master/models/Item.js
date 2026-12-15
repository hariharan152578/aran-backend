import mongoose from 'mongoose';

const ItemSchema = new mongoose.Schema({
  sku: { type: String, required: true, trim: true, unique: true, index: true },
  name: { type: String, required: true, trim: true, index: true },
  itemType: {
    type: String,
    enum: [
      'Raw Material',
      'Component',
      'Accessory',
      'Consumable',
      'Finished Goods',
      'Trading Goods',
      'Service',
      'Non-stock Item'
    ],
    default: 'Raw Material',
    index: true
  },
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'ItemCategory' },
  categoryName: { type: String, default: '' },
  brandId: { type: mongoose.Schema.Types.ObjectId, ref: 'ItemBrand' },
  brandName: { type: String, default: '' },
  baseUnit: { type: String, default: 'Nos' },
  secondaryUnit: { type: String, default: '' },
  conversionFactor: { type: Number, default: 1 },
  barcodes: [{ type: String, trim: true }],
  purchasePrice: { type: Number, default: 0 },
  salesPrice: { type: Number, default: 0 },
  wholesalePrice: { type: Number, default: 0 },
  mrp: { type: Number, default: 0 },
  hsnCode: { type: String, default: '' },
  taxRate: { type: Number, default: 18 },
  taxPreference: { type: String, enum: ['Taxable', 'Exempt', 'Nil Rated'], default: 'Taxable' },
  minStockLevel: { type: Number, default: 0 },
  trackInventory: { type: Boolean, default: true },
  trackBatch: { type: Boolean, default: false },
  trackSerial: { type: Boolean, default: false },
  linkedTemplateId: { type: mongoose.Schema.Types.ObjectId, ref: 'Template' },
  description: { type: String, default: '' },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

ItemSchema.index({ barcodes: 1 });

export default mongoose.model('Item', ItemSchema);

