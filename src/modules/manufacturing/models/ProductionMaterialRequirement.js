import mongoose from 'mongoose';

const ProductionMaterialRequirementSchema = new mongoose.Schema({
  productionOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'ManufacturingProductionLink', required: true, index: true },
  productionCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionCard', required: true },
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' },
  bomMaterialName: { type: String, required: true, trim: true },
  bomCategory: { type: String, default: 'Profiles' },
  bomQty: { type: Number, required: true, default: 0 },
  unit: { type: String, default: 'Nos' },
  conversionFactor: { type: Number, default: 1 },
  normalizedRequiredQty: { type: Number, required: true, default: 0 },
  reservedQty: { type: Number, default: 0 },
  issuedQty: { type: Number, default: 0 },
  consumedQty: { type: Number, default: 0 },
  returnedQty: { type: Number, default: 0 },
  scrapQty: { type: Number, default: 0 },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse' },
  reservationId: { type: mongoose.Schema.Types.ObjectId, ref: 'StockReservation' },
  mapped: { type: Boolean, default: false },
  status: {
    type: String,
    enum: ['Unmapped', 'Shortage', 'Partially Reserved', 'Reserved', 'Issued'],
    default: 'Unmapped'
  }
}, { timestamps: true });

ProductionMaterialRequirementSchema.index({ productionOrderId: 1, bomMaterialName: 1 }, { unique: true });

export default mongoose.model('ProductionMaterialRequirement', ProductionMaterialRequirementSchema);

