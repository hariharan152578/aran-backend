import mongoose from 'mongoose';

const ProductionCostSheetSchema = new mongoose.Schema({
  productionOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'ManufacturingProductionLink', required: true, unique: true },
  plannedMaterialCost: { type: Number, default: 0 },
  actualMaterialCost: { type: Number, default: 0 },
  returnedMaterialValue: { type: Number, default: 0 },
  scrapValue: { type: Number, default: 0 },
  materialVariance: { type: Number, default: 0 },
  acceptedFinishedGoodsQty: { type: Number, default: 0 },
  unitMaterialCost: { type: Number, default: 0 },
  costingMethod: { type: String, default: 'Weighted Average' },
  calculatedAt: { type: Date, default: Date.now },
  approvedBy: { type: String, default: '' },
  status: { type: String, enum: ['Draft', 'Approved'], default: 'Draft' }
}, { timestamps: true });

export default mongoose.model('ProductionCostSheet', ProductionCostSheetSchema);

