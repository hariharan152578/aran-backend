import mongoose from 'mongoose';

const ProductionScrapSchema = new mongoose.Schema({
  scrapNumber: { type: String, required: true, unique: true },
  productionOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'ManufacturingProductionLink', required: true },
  productionCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionCard', required: true },
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  itemName: { type: String, default: '' },
  scrapQty: { type: Number, required: true, min: 0.0001 },
  unit: { type: String, default: 'Nos' },
  scrapCategory: {
    type: String,
    enum: ['Cutting Waste', 'Damaged Material', 'Production Defect', 'Rejected FG', 'Reusable Scrap'],
    default: 'Cutting Waste'
  },
  scrapReason: { type: String, required: true },
  estimatedValue: { type: Number, default: 0 },
  recoverable: { type: Boolean, default: false },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse' },
  recordedBy: { type: String, default: 'System' },
  approvedBy: { type: String, default: '' },
  stockPosted: { type: Boolean, default: false },
  status: { type: String, enum: ['Draft', 'Approved', 'Posted'], default: 'Draft' }
}, { timestamps: true });

export default mongoose.model('ProductionScrap', ProductionScrapSchema);

